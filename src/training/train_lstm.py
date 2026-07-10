"""
Train the LSTM Autoencoder on benign rows only (unsupervised anomaly detection).

Architecture:
    Input(30, 83) → LSTM(64) → RepeatVector(30) → LSTM(64, return_seqs=True)
                 → TimeDistributed(Dense(83))
    Loss: MSE  |  Optimizer: Adam  |  EarlyStopping patience=5

Threshold: 99th percentile of benign validation MSE (target ≈ 0.9569).

Outputs:
    models/lstm_ae.h5      — trained model weights
    models/threshold.npy   — scalar threshold value

Usage:
    python -m src.training.train_lstm
    python -m src.training.train_lstm --epochs 30 --batch 128
"""

import sys
import argparse
import numpy as np
from pathlib import Path
from loguru import logger

sys.path.insert(0, str(Path(__file__).parent.parent.parent))

from config.settings import (
    DATA_PROCESSED, MODELS_DIR,
    WINDOW_SIZE, LSTM_UNITS, LSTM_EPOCHS, LSTM_BATCH, LSTM_PATIENCE,
    THRESHOLD_PCT, RANDOM_SEED,
)


def build_windows(X: np.ndarray, window_size: int) -> np.ndarray:
    """Slide a window over rows to build (N, window_size, features) tensor."""
    n = len(X) - window_size + 1
    return np.array([X[i:i + window_size] for i in range(n)], dtype="float32")


def compute_row_mse(model, windows: np.ndarray, batch_size: int = 512) -> np.ndarray:
    """Return per-window reconstruction MSE."""
    reconstructed = model.predict(windows, batch_size=batch_size, verbose=0)
    return np.mean((windows - reconstructed) ** 2, axis=(1, 2))


def build_model(window_size: int, n_features: int, units: int):
    import tensorflow as tf
    from tensorflow.keras import layers, models

    inp = layers.Input(shape=(window_size, n_features))
    enc = layers.LSTM(units, return_sequences=False)(inp)
    rep = layers.RepeatVector(window_size)(enc)
    dec = layers.LSTM(units, return_sequences=True)(rep)
    out = layers.TimeDistributed(layers.Dense(n_features))(dec)

    model = models.Model(inp, out)
    model.compile(optimizer="adam", loss="mse")
    return model


def run(epochs: int = LSTM_EPOCHS, batch: int = LSTM_BATCH) -> None:
    import tensorflow as tf
    tf.random.set_seed(RANDOM_SEED)

    MODELS_DIR.mkdir(parents=True, exist_ok=True)

    logger.info("Loading preprocessed arrays …")
    X_train   = np.load(DATA_PROCESSED / "X_train.npy")
    X_test    = np.load(DATA_PROCESSED / "X_test.npy")
    y_mc_train = np.load(DATA_PROCESSED / "y_mc_train.npy", allow_pickle=True)
    y_mc_test  = np.load(DATA_PROCESSED / "y_mc_test.npy",  allow_pickle=True)
    logger.info(f"  X_train={X_train.shape}  X_test={X_test.shape}")

    # Train on benign rows only
    X_benign_train = X_train[y_mc_train == "benign"]
    X_benign_test  = X_test[y_mc_test  == "benign"]
    logger.info(f"  Benign train rows: {len(X_benign_train)}")
    logger.info(f"  Benign test rows (for threshold):  {len(X_benign_test)}")

    # Build sliding windows
    W_train = build_windows(X_benign_train, WINDOW_SIZE)
    W_val   = build_windows(X_benign_test,  WINDOW_SIZE)
    logger.info(f"  W_train={W_train.shape}  W_val={W_val.shape}")

    n_features = X_train.shape[1]
    model = build_model(WINDOW_SIZE, n_features, LSTM_UNITS)
    model.summary(print_fn=lambda x: logger.info(x))

    callbacks = [
        tf.keras.callbacks.EarlyStopping(
            monitor="val_loss", patience=LSTM_PATIENCE, restore_best_weights=True
        ),
        tf.keras.callbacks.ReduceLROnPlateau(
            monitor="val_loss", factor=0.5, patience=2, min_lr=1e-6
        ),
    ]

    logger.info(f"Training ({epochs} epochs max, batch={batch}) …")
    history = model.fit(
        W_train, W_train,
        validation_data=(W_val, W_val),
        epochs=epochs,
        batch_size=batch,
        callbacks=callbacks,
        verbose=1,
    )

    best_val_loss = min(history.history["val_loss"])
    logger.info(f"Best val_loss: {best_val_loss:.6f}")

    # Compute threshold on benign validation windows
    val_mse = compute_row_mse(model, W_val)
    threshold = float(np.percentile(val_mse, THRESHOLD_PCT))
    logger.info(f"Threshold ({THRESHOLD_PCT}th pct of benign val MSE): {threshold:.4f}")
    logger.info(f"  (Reference value from original training: 0.9569)")

    # Evaluate FPR on benign (should be ~1% given 99th pct threshold)
    fpr = float((val_mse > threshold).mean())
    logger.info(f"Benign FPR (val): {fpr:.4f}  (target ≤ 0.01)")

    # Evaluate TPR on attack test windows
    X_attack_test = X_test[y_mc_test != "benign"]
    if len(X_attack_test) >= WINDOW_SIZE:
        W_attack = build_windows(X_attack_test, WINDOW_SIZE)
        attack_mse = compute_row_mse(model, W_attack)
        tpr = float((attack_mse > threshold).mean())
        logger.info(f"Attack TPR (test): {tpr:.4f}  (target ≥ 0.98)")
        logger.info(
            f"MSE separation: attack_mean={attack_mse.mean():.3f}  "
            f"benign_mean={val_mse.mean():.3f}  "
            f"ratio={attack_mse.mean()/val_mse.mean():.1f}x  (target >2x)"
        )

    # Save
    model.save(str(MODELS_DIR / "lstm_ae.h5"))
    np.save(MODELS_DIR / "threshold.npy", np.array(threshold))
    logger.success(f"Saved lstm_ae.h5 and threshold.npy ({threshold:.4f}) → {MODELS_DIR}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--epochs", type=int, default=LSTM_EPOCHS)
    parser.add_argument("--batch",  type=int, default=LSTM_BATCH)
    args = parser.parse_args()
    run(epochs=args.epochs, batch=args.batch)
