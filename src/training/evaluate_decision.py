"""
Offline replay: compare the legacy binary-threshold decision (RESPONSE_MATRIX)
against the new multi-criteria TOPSIS decision engine (src/decision/engine.py)
on the held-out test set, and report how alerts shift between response tiers.

Follows evaluate_lstm()'s own methodology exactly (window X_benign/X_attack
separately via windows()/compute_mse_array() from src.training.evaluate,
threshold-gate on MSE) so the reported flagged-window counts are directly
comparable to evaluate_lstm()'s FPR/TPR numbers, then additionally runs the
fused XGBoost model on each window's final row (the row detector.py would
actually classify) and feeds (attack_type, confidence, mse, criticality)
into both the legacy and new decision paths for every flagged window, under
both criticality values (the processed test arrays carry no device
identity, so both are evaluated rather than picking one).

Saves results to results/evaluation/decision_tier_shift.json.

Usage:
    python -m src.training.evaluate_decision
"""

import sys
import json
import argparse
import numpy as np
from pathlib import Path
from collections import defaultdict, Counter
from loguru import logger

sys.path.insert(0, str(Path(__file__).parent.parent.parent))

from config.settings import (
    DATA_PROCESSED, RESULTS_DIR, THRESHOLD_PATH,
    LSTM_MODEL_PATH, XGB_FUSED_PATH, LABEL_ENCODER_PATH,
)
from src.training.evaluate import windows, compute_mse_array

import joblib


def _replay_subset(name: str, X_subset: np.ndarray, lstm_model, xgb_model, le, threshold: float):
    """
    Mirrors evaluate_lstm()'s per-subset windowing, then additionally runs
    the fused XGBoost model on each window's final row (window(X)[j] covers
    X[j:j+WINDOW_SIZE], whose "final row" — the one detector.py would
    actually classify — is X[j+WINDOW_SIZE-1]).

    Returns arrays aligned by window index j: mse_arr, attack_type_pred,
    confidence, anomaly_mask.
    """
    from config.settings import WINDOW_SIZE

    W = windows(X_subset)
    mse_arr = compute_mse_array(lstm_model, W)
    final_rows = X_subset[WINDOW_SIZE - 1:]

    proba = xgb_model.predict_proba(final_rows)
    pred_idx = proba.argmax(axis=1)
    confidence = proba[np.arange(len(pred_idx)), pred_idx]
    attack_type_pred = le.inverse_transform(pred_idx)
    anomaly_mask = mse_arr > threshold

    logger.info(
        f"  {name}: {int(anomaly_mask.sum())}/{len(mse_arr)} windows flagged (mse > {threshold:.4f})"
    )
    return mse_arr, attack_type_pred, confidence, anomaly_mask


def evaluate_decision() -> None:
    from src.detection.model_loader import load_lstm_ae
    from src.detection.response import ResponseEngine, legacy_decide

    logger.info("── Decision Engine tier-shift evaluation ─────────────────────")
    X_test    = np.load(DATA_PROCESSED / "X_test.npy")
    y_mc_test = np.load(DATA_PROCESSED / "y_mc_test.npy", allow_pickle=True)
    threshold = float(np.load(THRESHOLD_PATH))
    lstm      = load_lstm_ae(str(LSTM_MODEL_PATH))
    xgb       = joblib.load(XGB_FUSED_PATH)
    le        = joblib.load(LABEL_ENCODER_PATH)
    response  = ResponseEngine()

    X_benign = X_test[y_mc_test == "benign"]
    X_attack = X_test[y_mc_test != "benign"]

    # (attack_type, criticality) -> Counter[(legacy_action, new_tier, new_action)]
    crosstab: dict = defaultdict(Counter)
    n_flagged        = {"standard": 0, "critical": 0}
    n_action_changed = {"standard": 0, "critical": 0}

    for name, X_subset in [("benign", X_benign), ("attack", X_attack)]:
        mse_arr, attack_type_pred, confidence, anomaly_mask = _replay_subset(
            name, X_subset, lstm, xgb, le, threshold,
        )
        for j in np.where(anomaly_mask)[0]:
            attack_type = str(attack_type_pred[j])
            conf        = float(confidence[j])
            mse_val     = float(mse_arr[j])
            for criticality in ("standard", "critical"):
                n_flagged[criticality] += 1
                legacy_action = legacy_decide(attack_type, conf, criticality)
                result = response.resolve(
                    f"eval::{criticality}", attack_type, conf, criticality, mse_val, threshold,
                )
                crosstab[(attack_type, criticality)][(legacy_action, result.tier, result.action)] += 1
                if legacy_action != result.action:
                    n_action_changed[criticality] += 1

    # ── Report ──────────────────────────────────────────────────────────────
    logger.info("\n── Tier shift by (attack_type, criticality) ───────────────────")
    by_attack_type: dict = {}
    for (attack_type, criticality), counter in sorted(crosstab.items()):
        total = sum(counter.values())
        transitions = [
            {"legacy_action": la, "new_tier": nt, "new_action": na, "count": c, "pct": round(100 * c / total, 1)}
            for (la, nt, na), c in counter.most_common()
        ]
        by_attack_type.setdefault(attack_type, {})[criticality] = {
            "total": total,
            "transitions": transitions,
        }
        top = transitions[0]
        changed = sum(t["count"] for t in transitions if t["legacy_action"] != t["new_action"])
        logger.info(
            f"  {attack_type:<12} {criticality:<9} n={total:<6} "
            f"top: {top['legacy_action']} → {top['new_action']} ({top['pct']}%)  "
            f"changed={100 * changed / total:.1f}%"
        )

    logger.info("\n── Overall ─────────────────────────────────────────────────────")
    summary = {}
    for criticality in ("standard", "critical"):
        pct = 100 * n_action_changed[criticality] / n_flagged[criticality] if n_flagged[criticality] else 0.0
        summary[criticality] = {
            "n_flagged": n_flagged[criticality],
            "n_action_changed": n_action_changed[criticality],
            "pct_action_changed": round(pct, 1),
        }
        logger.info(
            f"  {criticality:<9} n_flagged={n_flagged[criticality]:<6} "
            f"action changed vs. legacy: {n_action_changed[criticality]} ({pct:.1f}%)"
        )

    out_dir = Path(RESULTS_DIR) / "evaluation"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "decision_tier_shift.json"
    out_path.write_text(json.dumps({
        "threshold": threshold,
        "summary": summary,
        "by_attack_type": by_attack_type,
    }, indent=2))
    logger.success(f"Results saved → {out_path}")


def run() -> None:
    evaluate_decision()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.parse_args()
    run()
