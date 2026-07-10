"""
Compatibility loader for LSTM Autoencoder saved with Keras 3.

The model artifact was saved on the training machine with standalone Keras 3
(keras==3.14.1), which uses a different h5 weight format and serialisation
than the Keras 2 bundled with TensorFlow 2.15 on this machine.

This module rebuilds the exact architecture with tf.keras (Keras 2) and
manually assigns weights from the Keras 3 h5 file, bypassing config
deserialisation entirely.

Architecture (must match training exactly):
    Input(30, 83)
    → LSTM(64, return_sequences=False)
    → RepeatVector(30)
    → LSTM(64, return_sequences=True)
    → TimeDistributed(Dense(83))
"""

import h5py
import numpy as np
import tensorflow as tf
from tensorflow.keras import layers, models
from loguru import logger

from config.settings import WINDOW_SIZE, LSTM_UNITS


def build_lstm_ae(
    window_size: int = WINDOW_SIZE,
    n_features: int = 83,
    units: int = LSTM_UNITS,
) -> tf.keras.Model:
    inp = layers.Input(shape=(window_size, n_features), name="input_layer")
    enc = layers.LSTM(units, return_sequences=False, name="lstm")(inp)
    rep = layers.RepeatVector(window_size, name="repeat_vector")(enc)
    dec = layers.LSTM(units, return_sequences=True,  name="lstm_1")(rep)
    out = layers.TimeDistributed(layers.Dense(n_features), name="time_distributed")(dec)
    model = models.Model(inp, out, name="lstm_autoencoder")
    model.compile(optimizer="adam", loss="mse")
    return model


def _read_keras3_weights(h5_path: str) -> dict:
    """
    Parse the Keras 3 h5 weight structure:
        model_weights/{layer}/{layer}/{sublayer}/{param}
    Returns flat dict of {logical_name: np.ndarray}.
    """
    weights = {}
    with h5py.File(h5_path, "r") as f:
        wg = f["model_weights"]

        # LSTM encoder (first LSTM layer)
        weights["lstm_kernel"]            = wg["lstm"]["lstm"]["lstm_cell"]["kernel"][()]
        weights["lstm_recurrent_kernel"]  = wg["lstm"]["lstm"]["lstm_cell"]["recurrent_kernel"][()]
        weights["lstm_bias"]              = wg["lstm"]["lstm"]["lstm_cell"]["bias"][()]

        # LSTM decoder (second LSTM layer)
        weights["lstm1_kernel"]           = wg["lstm_1"]["lstm_1"]["lstm_cell"]["kernel"][()]
        weights["lstm1_recurrent_kernel"] = wg["lstm_1"]["lstm_1"]["lstm_cell"]["recurrent_kernel"][()]
        weights["lstm1_bias"]             = wg["lstm_1"]["lstm_1"]["lstm_cell"]["bias"][()]

        # TimeDistributed(Dense)
        weights["td_kernel"]              = wg["time_distributed"]["time_distributed"]["dense"]["kernel"][()]
        weights["td_bias"]                = wg["time_distributed"]["time_distributed"]["dense"]["bias"][()]

    return weights


def load_lstm_ae(h5_path: str) -> tf.keras.Model:
    """
    Build a Keras 2 LSTM Autoencoder and load weights from a Keras 3 h5 file.
    Returns a ready-to-use model.
    """
    logger.info(f"Building LSTM Autoencoder (window={WINDOW_SIZE}, features=83, units={LSTM_UNITS})")
    model = build_lstm_ae()

    logger.info(f"Loading weights from Keras 3 h5: {h5_path}")
    w = _read_keras3_weights(h5_path)

    model.get_layer("lstm").set_weights([
        w["lstm_kernel"],
        w["lstm_recurrent_kernel"],
        w["lstm_bias"],
    ])
    model.get_layer("lstm_1").set_weights([
        w["lstm1_kernel"],
        w["lstm1_recurrent_kernel"],
        w["lstm1_bias"],
    ])
    model.get_layer("time_distributed").set_weights([
        w["td_kernel"],
        w["td_bias"],
    ])

    # Quick sanity check
    dummy = np.zeros((1, WINDOW_SIZE, 83), dtype="float32")
    out   = model.predict(dummy, verbose=0)
    assert out.shape == (1, WINDOW_SIZE, 83), f"Unexpected output shape: {out.shape}"
    logger.success("LSTM Autoencoder loaded and verified.")
    return model
