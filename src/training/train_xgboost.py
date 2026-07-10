"""
Train XGBoost classifiers for 8-class attack classification.

Three models (for ablation study):
  - xgb_fused.pkl       : all 83 features  (F1 macro target ≥ 0.92)
  - xgb_sensor_only.pkl : 10 sensor features
  - xgb_network_only.pkl: 73 network features

Usage:
    python -m src.training.train_xgboost
    python -m src.training.train_xgboost --model fused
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
    XGB_N_ESTIMATORS, XGB_MAX_DEPTH, XGB_LR, RANDOM_SEED,
    SENSOR_FEATURE_PREFIXES, NETWORK_FEATURE_PREFIXES,
)

import joblib
from xgboost import XGBClassifier
from sklearn.preprocessing import LabelEncoder
from sklearn.metrics import classification_report, f1_score


def _load_feature_indices(audit: dict, prefixes: tuple) -> list[int]:
    feats = audit["all_features_ordered"]
    return [i for i, f in enumerate(feats) if f.startswith(prefixes)]


def _make_xgb() -> XGBClassifier:
    return XGBClassifier(
        n_estimators=XGB_N_ESTIMATORS,
        max_depth=XGB_MAX_DEPTH,
        learning_rate=XGB_LR,
        eval_metric="mlogloss",
        random_state=RANDOM_SEED,
        n_jobs=-1,
        tree_method="hist",
        use_label_encoder=False,
    )


def train_and_eval(
    X_train: np.ndarray,
    y_train: np.ndarray,
    X_test: np.ndarray,
    y_test: np.ndarray,
    le: LabelEncoder,
    name: str,
    save_path: Path,
) -> float:
    logger.info(f"Training {name} ({X_train.shape[1]} features) …")
    model = _make_xgb()
    model.fit(
        X_train, le.transform(y_train),
        eval_set=[(X_test, le.transform(y_test))],
        verbose=100,
    )
    y_pred = le.inverse_transform(model.predict(X_test))
    f1 = f1_score(y_test, y_pred, average="macro")
    logger.info(f"\n{classification_report(y_test, y_pred, digits=4)}")
    logger.info(f"{name} F1 macro = {f1:.4f}")
    joblib.dump(model, save_path)
    logger.success(f"Saved {save_path.name} → {save_path}")
    return f1


def run(model_choice: str = "all") -> None:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)

    logger.info("Loading preprocessed arrays …")
    X_train    = np.load(DATA_PROCESSED / "X_train.npy")
    X_test     = np.load(DATA_PROCESSED / "X_test.npy")
    y_mc_train = np.load(DATA_PROCESSED / "y_mc_train.npy", allow_pickle=True)
    y_mc_test  = np.load(DATA_PROCESSED / "y_mc_test.npy",  allow_pickle=True)
    logger.info(f"  X_train={X_train.shape}  X_test={X_test.shape}")

    audit = json.loads(FEATURE_AUDIT_PATH.read_text())
    all_feats = audit["all_features_ordered"]
    logger.info(f"  Feature audit: {len(all_feats)} features")

    # LabelEncoder — fit on all 8 classes
    le = LabelEncoder()
    le.fit(np.concatenate([y_mc_train, y_mc_test]))
    logger.info(f"  Classes: {list(le.classes_)}")
    joblib.dump(le, MODELS_DIR / "label_encoder.pkl")
    logger.info(f"  label_encoder.pkl saved")

    # Feature subsets for ablation
    sensor_idx  = _load_feature_indices(audit, SENSOR_FEATURE_PREFIXES)
    network_idx = _load_feature_indices(audit, NETWORK_FEATURE_PREFIXES)
    fused_idx   = list(range(len(all_feats)))

    logger.info(
        f"  Sensor={len(sensor_idx)} feats  "
        f"Network={len(network_idx)} feats  "
        f"Fused={len(fused_idx)} feats"
    )

    results = {}

    if model_choice in ("all", "fused"):
        results["fused"] = train_and_eval(
            X_train[:, fused_idx],   y_mc_train,
            X_test[:, fused_idx],    y_mc_test,
            le, "XGBoost-fused",
            MODELS_DIR / "xgb_fused.pkl",
        )

    if model_choice in ("all", "sensor"):
        results["sensor_only"] = train_and_eval(
            X_train[:, sensor_idx],  y_mc_train,
            X_test[:, sensor_idx],   y_mc_test,
            le, "XGBoost-sensor_only",
            MODELS_DIR / "xgb_sensor_only.pkl",
        )

    if model_choice in ("all", "network"):
        results["network_only"] = train_and_eval(
            X_train[:, network_idx], y_mc_train,
            X_test[:, network_idx],  y_mc_test,
            le, "XGBoost-network_only",
            MODELS_DIR / "xgb_network_only.pkl",
        )

    logger.info("── Ablation summary ─────────────────────────────")
    for name, f1 in results.items():
        logger.info(f"  {name:20s}: F1 macro = {f1:.4f}")
    logger.info("─────────────────────────────────────────────────")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--model", choices=["all", "fused", "sensor", "network"], default="all"
    )
    args = parser.parse_args()
    run(model_choice=args.model)
