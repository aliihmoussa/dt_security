"""
Full preprocessing pipeline for CIC IIoT 2025 DataSense.

Steps (in order, as verified in project context):
  1. Load and combine attack + benign CSVs
  2. Engineer 12 binary features (port + proto + sensor-type)
  3. Select F=83 features in deterministic order; write feature_audit.json
  4. Replace inf → nan, fill nan with column median
  5. Stratified 80/20 split on label2
  6. StandardScaler fit on training set ONLY, transform both
  7. SMOTE on training set ONLY: web→5000, bruteforce→5000
  8. Save all artifacts to data/processed/ and models/

Usage:
    python -m src.preprocessing.pipeline
    python -m src.preprocessing.pipeline --skip-smote
"""

import json
import sys
import argparse
import numpy as np
import pandas as pd
from pathlib import Path
from loguru import logger

# Allow running as __main__ from repo root
sys.path.insert(0, str(Path(__file__).parent.parent.parent))

from config.settings import (
    ATTACK_CSV, BENIGN_CSV, DATA_PROCESSED, MODELS_DIR,
    FEATURE_AUDIT_PATH, SCALER_PATH, TEST_SIZE, RANDOM_SEED, SMOTE_TARGETS,
)
from src.preprocessing.features import engineer_all, ENGINEERED_FEATURE_NAMES

import joblib
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler


# ── Column groups ──────────────────────────────────────────────────────────────

# 13 columns dropped for leakage or redundancy (replaced by engineered features)
_DROP_COLS = [
    "network_ips_all", "network_ips_src", "network_ips_dst",
    "network_macs_all", "network_macs_src", "network_macs_dst",
    "network_ports_all", "network_ports_src", "network_ports_dst",
    "network_protocols_all", "network_protocols_src", "network_protocols_dst",
    "log_data-types",
]

# Label columns — not used as features
_LABEL_COLS = ["label1", "label2", "label3", "label4", "device_name"]

# 7 numeric sensor/log columns that survive after dropping _DROP_COLS
_SENSOR_NUMERIC = [
    "log_data-ranges_avg",
    "log_data-ranges_max",
    "log_data-ranges_min",
    "log_data-ranges_std_deviation",
    "log_data-types_count",
    "log_interval-messages",
    "log_messages_count",
]


def _build_feature_list(df: pd.DataFrame) -> list[str]:
    """
    Return the canonical ordered list of 83 feature names.

    Order: network_* numeric (64) → sensor/log numeric (7) →
           feat_port_* (5) → feat_proto_* (4) → feat_sensor_* (3)
    """
    all_cols = set(df.columns)
    drop = set(_DROP_COLS) | set(_LABEL_COLS)

    network_feats = sorted([
        c for c in all_cols
        if c.startswith("network_") and c not in drop
    ])
    sensor_feats = [c for c in _SENSOR_NUMERIC if c in all_cols]
    port_feats   = [c for c in ENGINEERED_FEATURE_NAMES if c.startswith("feat_port_")]
    proto_feats  = [c for c in ENGINEERED_FEATURE_NAMES if c.startswith("feat_proto_")]
    sensor_type_feats = [c for c in ENGINEERED_FEATURE_NAMES if c.startswith("feat_sensor_")]

    features = network_feats + sensor_feats + port_feats + proto_feats + sensor_type_feats
    assert len(features) == 83, f"Expected 83 features, got {len(features)}: {features}"
    return features


def run(skip_smote: bool = False) -> None:
    DATA_PROCESSED.mkdir(parents=True, exist_ok=True)
    MODELS_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Load CSVs
    logger.info("Loading CSVs …")
    assert ATTACK_CSV.exists(), f"Missing: {ATTACK_CSV}"
    assert BENIGN_CSV.exists(), f"Missing: {BENIGN_CSV}"

    df_attack = pd.read_csv(ATTACK_CSV, low_memory=False)
    df_benign = pd.read_csv(BENIGN_CSV, low_memory=False)
    logger.info(f"  attack={df_attack.shape}  benign={df_benign.shape}")

    df = pd.concat([df_attack, df_benign], ignore_index=True)
    logger.info(f"  combined={df.shape}")

    # 2. Engineer 12 binary features
    logger.info("Engineering binary features …")
    df = engineer_all(df)

    # 3. Select F=83 and write feature_audit.json
    logger.info("Building feature list …")
    feature_names = _build_feature_list(df)

    audit = {
        "n_features": len(feature_names),
        "all_features_ordered": feature_names,
        "sensor_features":  [f for f in feature_names if f.startswith("log_") or f.startswith("feat_sensor_")],
        "network_features": [f for f in feature_names if f.startswith("network_") or f.startswith("feat_port_") or f.startswith("feat_proto_")],
    }
    FEATURE_AUDIT_PATH.parent.mkdir(parents=True, exist_ok=True)
    FEATURE_AUDIT_PATH.write_text(json.dumps(audit, indent=2))
    logger.info(f"  feature_audit.json written ({len(feature_names)} features)")

    X = df[feature_names].copy()
    y_mc  = df["label2"].values          # 8-class multi-class target
    y_bin = (df["label1"] == "attack").astype(int).values

    # 4. Replace inf → nan, fill nan with column median
    logger.info("Cleaning inf/nan …")
    X.replace([np.inf, -np.inf], np.nan, inplace=True)
    X.fillna(X.median(numeric_only=True), inplace=True)
    assert X.isna().sum().sum() == 0, "NaN values remain after fill"
    logger.info("  No NaN/inf remaining.")

    # 5. Stratified 80/20 split on label2
    logger.info("Splitting train/test …")
    X_train, X_test, y_mc_train, y_mc_test, y_bin_train, y_bin_test = train_test_split(
        X.values.astype("float32"), y_mc, y_bin,
        test_size=TEST_SIZE,
        stratify=y_mc,
        random_state=RANDOM_SEED,
    )
    logger.info(f"  train={X_train.shape}  test={X_test.shape}")

    # 6. Scale (fit on train only)
    logger.info("Scaling …")
    scaler = StandardScaler()
    X_train = scaler.fit_transform(X_train).astype("float32")
    X_test  = scaler.transform(X_test).astype("float32")
    joblib.dump(scaler, SCALER_PATH)
    logger.info(f"  scaler.pkl saved → {SCALER_PATH}")

    # 7. SMOTE on train only
    if not skip_smote:
        logger.info("Applying SMOTE …")
        from imblearn.over_sampling import SMOTE

        smote = SMOTE(
            sampling_strategy={
                cls: n for cls, n in SMOTE_TARGETS.items()
                if (y_mc_train == cls).sum() < n
            },
            random_state=RANDOM_SEED,
            k_neighbors=5,
        )
        X_train, y_mc_train = smote.fit_resample(X_train, y_mc_train)
        X_train = X_train.astype("float32")
        logger.info(f"  After SMOTE: train={X_train.shape}")

        # Rebuild binary labels after SMOTE (synthetic rows are attacks)
        y_bin_train_new = np.where(y_mc_train == "benign", 0, 1)
        y_bin_train = y_bin_train_new

    # 8. Save
    logger.info("Saving artifacts …")
    np.save(DATA_PROCESSED / "X_train.npy",      X_train)
    np.save(DATA_PROCESSED / "X_test.npy",       X_test)
    np.save(DATA_PROCESSED / "y_mc_train.npy",   y_mc_train)
    np.save(DATA_PROCESSED / "y_mc_test.npy",    y_mc_test)
    np.save(DATA_PROCESSED / "y_bin_train.npy",  y_bin_train)
    np.save(DATA_PROCESSED / "y_bin_test.npy",   y_bin_test)
    logger.success(f"All artifacts saved to {DATA_PROCESSED}")

    logger.info("Summary:")
    logger.info(f"  X_train : {X_train.shape}  dtype={X_train.dtype}")
    logger.info(f"  X_test  : {X_test.shape}  dtype={X_test.dtype}")
    for cls in sorted(set(y_mc_train)):
        n = (y_mc_train == cls).sum()
        logger.info(f"    train {cls}: {n}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--skip-smote", action="store_true")
    args = parser.parse_args()
    run(skip_smote=args.skip_smote)
