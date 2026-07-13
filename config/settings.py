import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent.parent / ".env")

# ── Paths ──────────────────────────────────────────────────────────────────────
ROOT_DIR       = Path(__file__).parent.parent
DATA_RAW       = ROOT_DIR / "data" / "raw"
DATA_PROCESSED = ROOT_DIR / "data" / "processed"
MODELS_DIR     = ROOT_DIR / "models"
LOGS_DIR       = ROOT_DIR / Path(os.getenv("LOG_DIR", "logs"))
RESULTS_DIR    = ROOT_DIR / "results"

# ── Model artifacts (must exist before running detector) ──────────────────────
LSTM_MODEL_PATH    = MODELS_DIR / "lstm_ae_best.h5"   # best EarlyStopping checkpoint
THRESHOLD_PATH     = MODELS_DIR / "threshold.npy"
XGB_FUSED_PATH     = MODELS_DIR / "xgb_fused.pkl"
XGB_SENSOR_PATH    = MODELS_DIR / "xgb_sensor_only.pkl"
XGB_NETWORK_PATH   = MODELS_DIR / "xgb_network_only.pkl"
SCALER_PATH        = MODELS_DIR / "scaler.pkl"
LABEL_ENCODER_PATH = MODELS_DIR / "label_encoder.pkl"
FEATURE_AUDIT_PATH = ROOT_DIR / "data" / "feature_audit.json"

# ── Preprocessing ──────────────────────────────────────────────────────────────
ATTACK_CSV  = DATA_RAW / "attack_samples_1sec.csv"
BENIGN_CSV  = DATA_RAW / "benign_samples_1sec.csv"
TEST_SIZE   = 0.20
RANDOM_SEED = 42

SMOTE_TARGETS = {
    "web":        5000,
    "bruteforce": 5000,
}

# ── Detection pipeline ─────────────────────────────────────────────────────────
WINDOW_SIZE          = 30       # rows fed to LSTM
CONSECUTIVE_WINDOWS  = 2        # anomalous windows before alert fires
CONFIDENCE_THRESHOLD = 0.90     # below → human-in-the-loop, no auto action
SHAP_TIMEOUT_MS      = 300      # async SHAP budget; fallback to gain if exceeded
                                  # (measured real TreeExplainer cost on this model: ~189ms;
                                  #  100ms was too tight and caused every alert to silently
                                  #  fall back to the static gain-based ranking instead of
                                  #  real per-alert SHAP. Runs in an async background thread,
                                  #  so this doesn't affect detection/response latency.)
ALERT_COOLDOWN_SECONDS = 60     # suppress repeat alerts for same device within this window

# LSTM training
LSTM_UNITS     = 64
LSTM_EPOCHS    = 50
LSTM_BATCH     = 256
LSTM_PATIENCE  = 5
THRESHOLD_PCT  = 99             # percentile of benign val MSE → threshold

# XGBoost training
XGB_N_ESTIMATORS = 300
XGB_MAX_DEPTH    = 6
XGB_LR           = 0.1

# ── Replay speeds (rows/sec) per CSV sampling interval ─────────────────────────
REPLAY_SPEEDS = {
    "1s":  1.0,
    "5s":  0.2,
    "10s": 0.1,
}

# ── MQTT ───────────────────────────────────────────────────────────────────────
MQTT_BROKER       = os.getenv("MQTT_BROKER", "localhost")
MQTT_PORT         = int(os.getenv("MQTT_PORT", 1883))
MQTT_TOPIC_PREFIX = os.getenv("MQTT_TOPIC_PREFIX", "factory")
MQTT_QOS_TELEMETRY = 1
MQTT_QOS_ALERT     = 2

# ── InfluxDB ───────────────────────────────────────────────────────────────────
INFLUX_URL    = os.getenv("INFLUX_URL", "http://localhost:8086")
INFLUX_TOKEN  = os.getenv("INFLUX_TOKEN", "mytoken123")
INFLUX_ORG    = os.getenv("INFLUX_ORG", "dt-security")
INFLUX_BUCKET = os.getenv("INFLUX_BUCKET", "sensors")

INFLUX_MEASUREMENT_FEATURES = "iiot_features"
INFLUX_MEASUREMENT_ALERTS   = "alerts"
INFLUX_MEASUREMENT_SHAP     = "shap_values"
INFLUX_MEASUREMENT_LATENCY  = "pipeline_latency"

# Query must reach back far enough for the slowest replay (10s CSV, 30 rows = 5m)
INFLUX_WINDOW_LOOKBACK = "-3m"

# ── Eclipse Ditto ──────────────────────────────────────────────────────────────
DITTO_URL       = os.getenv("DITTO_URL", "http://localhost:8080")
DITTO_USER      = os.getenv("DITTO_USER", "ditto")
DITTO_PASSWORD  = os.getenv("DITTO_PASSWORD", "ditto")
DITTO_NAMESPACE = os.getenv("DITTO_NAMESPACE", "factory")
DITTO_TIMEOUT   = 5     # seconds per REST call

# ── Graduated response matrix (LEGACY — see note) ──────────────────────────────
# RESPONSE_MATRIX and HUMAN_CONFIRMATION_REQUIRED are retained only for
# src/detection/response.py:legacy_decide(), used by
# src/training/evaluate_decision.py to compare the pre-TOPSIS decision logic
# against the live multi-criteria decision engine (config/decision_config.yaml,
# src/decision/engine.py). They are no longer read by the live decision path
# in ResponseEngine.decide() — do not assume they are authoritative.
#
# Maps (attack_type, device_criticality) → action string
# Actions: "rate_limit" | "lock_mqtt" | "blocked" | "quarantine" | "alert_only"
RESPONSE_MATRIX = {
    ("recon",       "standard"): "rate_limit",
    ("recon",       "critical"): "rate_limit",
    ("bruteforce",  "standard"): "lock_mqtt",
    ("bruteforce",  "critical"): "lock_mqtt",
    ("dos",         "standard"): "blocked",
    ("dos",         "critical"): "rate_limit",       # + human alert
    ("ddos",        "standard"): "blocked",
    ("ddos",        "critical"): "rate_limit",       # + human alert
    ("mitm",        "standard"): "quarantine",
    ("mitm",        "critical"): "quarantine",
    ("malware",     "standard"): "blocked",
    ("malware",     "critical"): "blocked",
    ("web",         "standard"): "rate_limit",
    ("web",         "critical"): "rate_limit",
    ("benign",      "standard"): "alert_only",
    ("benign",      "critical"): "alert_only",
}

# Actions that require human confirmation even if confidence ≥ threshold
HUMAN_CONFIRMATION_REQUIRED = {
    ("dos",  "critical"),
    ("ddos", "critical"),
}

# Rate limit value applied to Ditto property when action = "rate_limit"
RATE_LIMIT_PPS = 100  # max packets per second

# Dynamic MQTT QoS per response action (written to Ditto; simulator reads before each publish)
# QoS-1: at-least-once (normal telemetry)
# QoS-2: exactly-once  (attack-mode — guarantees delivery for forensic timeline integrity)
MQTT_QOS_BY_ACTION: dict[str, int] = {
    "rate_limit":  2,   # throttled but still transmitting — upgrade reliability
    "lock_mqtt":   2,   # credential revoked — last messages must be exactly-once
    "quarantine":  2,   # isolated for forensics — no duplicates allowed
    "blocked":     1,   # fully stopped; value is reset when device returns to active
    "alert_only":  1,   # low-severity / monitoring only; keep normal QoS
}

# ── Flask dashboard ────────────────────────────────────────────────────────────
FLASK_PORT  = int(os.getenv("FLASK_PORT", 5050))
FLASK_DEBUG = os.getenv("FLASK_DEBUG", "false").lower() == "true"

# ── Logging ────────────────────────────────────────────────────────────────────
LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO")

# ── DataSense device list (40 devices from CIC IIoT 2025) ─────────────────────
DATASENSE_DEVICES = [f"sensor_device_{i:02d}" for i in range(1, 41)]

CRITICAL_DEVICES = {
    "sensor_device_01",
    "sensor_device_02",
    "sensor_device_05",
    "sensor_device_10",
}

# ── Feature subsets for ablation ───────────────────────────────────────────────
# Populated at runtime from feature_audit.json; defined here as empty defaults.
SENSOR_FEATURE_PREFIXES  = ("log_", "feat_sensor_")
NETWORK_FEATURE_PREFIXES = ("network_", "feat_port_", "feat_proto_")
