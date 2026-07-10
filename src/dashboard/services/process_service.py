import signal
import subprocess
import threading
from typing import Optional
from loguru import logger

_SCRIPTS: dict[str, dict] = {
    "evaluate": {
        "name":        "Model Evaluation",
        "description": (
            "Runs offline evaluation on the held-out test set (20% stratified split). "
            "Loads trained model artifacts from models/ and test arrays from data/processed/. "
            "Prints structured results you can copy directly into the paper."
        ),
        "cmd":         ["-m", "src.training.evaluate"],
        "duration":    "~2–5 min",
        "produces": [
            "Table 1 — Per-class precision, recall, F1 for fused + ablation models",
            "Table 2 — 8×8 confusion matrix for XGBoost fused model",
            "LSTM-AE — FPR, TPR, FNR, MSE separation (benign vs attack)",
            "Ablation — Fused (83 feat) vs sensor-only (10) vs network-only (73) F1-macro",
            "Practical FNR — high-confidence false benign rate on attack samples",
        ],
        "params": [
            {
                "key":     "model",
                "arg":     "--model",
                "label":   "Evaluate",
                "default": "all",
                "type":    "select",
                "options": [
                    {"value": "all",      "label": "All (LSTM-AE + XGBoost + Ablation)"},
                    {"value": "lstm",     "label": "LSTM-AE only (FPR / TPR / FNR)"},
                    {"value": "xgboost",  "label": "XGBoost only (F1 + Confusion matrix)"},
                ],
            },
        ],
    },
    "benchmark": {
        "name":        "Latency Benchmark",
        "description": (
            "Measures end-to-end pipeline latency across all 7 Δt stages "
            "(MQTT receive → InfluxDB query → LSTM → XGBoost → Ditto → alert write). "
            "Replays real traffic rows and records per-stage timing."
        ),
        "cmd":         ["scripts/benchmark_latency.py"],
        "duration":    "~1 min (1k) · ~10 min (10k)",
        "produces": [
            "Table 3 — min / median / P95 / P99 / max per Δt stage",
            "Saved to results/evaluation/latency_benchmark.json",
        ],
        "params": [
            {
                "key":     "samples",
                "arg":     "--samples",
                "label":   "Samples",
                "default": "1000",
                "type":    "number",
                "hint":    "1 000 = fast preview · 10 000 = full Table 3",
            },
            {
                "key":     "window_sizes",
                "arg":     "--window-sizes",
                "label":   "Window sizes (s)",
                "default": "1 10",
                "type":    "text",
                "hint":    "space-separated e.g. 1 3 5 10",
                "multi":   True,
            },
        ],
    },
    "setup_ditto": {
        "name":        "Provision Ditto Things",
        "description": (
            "Creates or resets all 40 Eclipse Ditto Things in the factory: namespace. "
            "Safe to run multiple times — existing Things are patched, not deleted. "
            "Run this after docker compose up if the Things were wiped."
        ),
        "cmd":         ["scripts/setup_ditto_things.py"],
        "duration":    "~30 s",
        "produces": [
            "40 Ditto Things created/reset with status=active",
            "Critical devices (dev_01, dev_02, dev_05, dev_10) flagged",
        ],
        "params": [],
    },
    "threshold_sweep": {
        "name":        "Threshold Sweep (LSTM-AE)",
        "description": (
            "Evaluates LSTM Autoencoder performance across multiple anomaly thresholds "
            "WITHOUT retraining. Computes MSE on the held-out test set once, then applies "
            "each threshold to derive TPR / FPR / FNR and the full confusion matrix. "
            "Use this to find a threshold that achieves FPR ≤ 1% with minimal TPR loss."
        ),
        "cmd":         ["-m", "src.training.evaluate"],
        "duration":    "~3–5 min",
        "produces": [
            "TPR / FPR / FNR for each threshold",
            "Confusion matrix (TP, FP, TN, FN) per threshold",
            "Best threshold recommendation with delta vs current",
            "Saved to results/evaluation/threshold_sweep.json",
        ],
        "params": [
            {
                "key":     "threshold_sweep",
                "arg":     "--threshold-sweep",
                "label":   "Mode",
                "default": "",
                "type":    "flag",
            },
            {
                "key":     "thresholds",
                "arg":     "--thresholds",
                "label":   "Thresholds to test",
                "default": "0.95 0.97 0.98 0.99 1.00 1.02 1.05",
                "type":    "text",
                "hint":    "space-separated floats · current = 0.9569",
                "multi":   True,
            },
        ],
    },
}

_VALID_MODES        = {"benign", "attack", "mixed"}
_VALID_ATTACK_TYPES = {"ddos", "dos", "malware", "mitm", "recon", "bruteforce", "web"}
_VALID_DEVICES      = {f"sensor_device_{i:02d}" for i in range(1, 41)}
_MAX_ROWS           = 10_000
_SPEED_RANGE        = (0.1, 10.0)


class ProcessService:
    """Thread-safe subprocess lifecycle manager for detector, simulator, and scripts."""

    def __init__(self, python_exec: str, project_root: str, socketio):
        self._python   = python_exec
        self._root     = project_root
        self._socketio = socketio
        self._lock     = threading.Lock()

        self._simulator_proc: Optional[subprocess.Popen] = None
        self._detector_proc:  Optional[subprocess.Popen] = None
        self._script_procs:   dict[str, subprocess.Popen] = {}

    # ── Simulator ─────────────────────────────────────────────────────────────

    def start_simulator(self, config: dict) -> dict:
        mode        = config.get("mode", "benign")
        attack_type = config.get("attack_type", "ddos")
        rows        = config.get("rows", 60)
        speed       = config.get("speed", 0.5)
        device      = config.get("device", "sensor_device_03")

        self._validate_simulator(mode, attack_type, rows, speed, device)

        with self._lock:
            if self._is_running(self._simulator_proc):
                raise RuntimeError("Simulator already running")

            cmd = [
                self._python, "-m", "src.simulation.simulator",
                mode,
                "--rows", str(int(rows)),
                "--speed", str(float(speed)),
                "--device", device,
            ]
            if mode in {"attack", "mixed"}:
                cmd += ["--attack-type", attack_type]

            self._simulator_proc = self._spawn(cmd, "sim_log")
            return {"status": "started", "pid": self._simulator_proc.pid}

    def stop_simulator(self) -> dict:
        with self._lock:
            return self._terminate(self._simulator_proc)

    def simulator_running(self) -> bool:
        return self._is_running(self._simulator_proc)

    # ── Detector ──────────────────────────────────────────────────────────────

    def start_detector(self) -> dict:
        with self._lock:
            if self._is_running(self._detector_proc):
                raise RuntimeError("Detector already running")

            cmd = [self._python, "-m", "src.detection.detector", "--log-level", "INFO"]
            self._detector_proc = self._spawn(cmd, "det_log")
            return {"status": "started", "pid": self._detector_proc.pid}

    def stop_detector(self) -> dict:
        with self._lock:
            return self._terminate(self._detector_proc)

    def detector_running(self) -> bool:
        return self._is_running(self._detector_proc)

    # ── Scripts ───────────────────────────────────────────────────────────────

    def list_scripts(self) -> list[dict]:
        return [
            {
                "key":         key,
                "name":        meta["name"],
                "description": meta["description"],
                "duration":    meta["duration"],
                "produces":    meta.get("produces", []),
                "params":      meta.get("params", []),
                "running":     self._is_running(self._script_procs.get(key)),
            }
            for key, meta in _SCRIPTS.items()
        ]

    def run_script(self, key: str, param_vals: dict) -> dict:
        if key not in _SCRIPTS:
            raise KeyError(f"Unknown script: {key}")

        with self._lock:
            if self._is_running(self._script_procs.get(key)):
                raise RuntimeError(f"Script '{key}' is already running")

            extra = self._build_extra_args(_SCRIPTS[key], param_vals)
            cmd   = [self._python] + _SCRIPTS[key]["cmd"] + extra
            self._script_procs[key] = self._spawn(cmd, "script_log", extra_payload={"key": key})
            return {"status": "started", "pid": self._script_procs[key].pid}

    def stop_script(self, key: str) -> dict:
        if key not in _SCRIPTS:
            raise KeyError(f"Unknown script: {key}")
        with self._lock:
            return self._terminate(self._script_procs.get(key))

    def script_running(self, key: str) -> bool:
        if key not in _SCRIPTS:
            raise KeyError(f"Unknown script: {key}")
        return self._is_running(self._script_procs.get(key))

    # ── Internal helpers ──────────────────────────────────────────────────────

    def _spawn(
        self,
        cmd: list[str],
        event: str,
        extra_payload: Optional[dict] = None,
    ) -> subprocess.Popen:
        proc = subprocess.Popen(
            cmd,
            cwd=self._root,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        # Capture local references — do NOT close over mutable instance state
        proc_ref      = proc
        socketio_ref  = self._socketio
        payload_extra = extra_payload or {}

        def _stream():
            for line in proc_ref.stdout:
                socketio_ref.emit(event, {"line": line.rstrip(), **payload_extra})
            if payload_extra:
                key = payload_extra.get("key", "")
                socketio_ref.emit(event, {"line": f"--- [{key}] finished ---", **payload_extra})

        threading.Thread(target=_stream, daemon=True).start()
        return proc

    @staticmethod
    def _terminate(proc: Optional[subprocess.Popen]) -> dict:
        if proc and proc.poll() is None:
            proc.send_signal(signal.SIGTERM)
            return {"status": "stopped"}
        return {"status": "not_running"}

    @staticmethod
    def _is_running(proc: Optional[subprocess.Popen]) -> bool:
        return proc is not None and proc.poll() is None

    @staticmethod
    def _build_extra_args(script_meta: dict, param_vals: dict) -> list[str]:
        extra: list[str] = []
        for p in script_meta.get("params", []):
            if p.get("type") == "flag":
                extra.append(p["arg"])   # boolean flag — no value
                continue
            val = str(param_vals.get(p["key"], p["default"])).strip()
            if val:
                extra.append(p["arg"])
                extra.extend(val.split()) if p.get("multi") else extra.append(val)
        return extra

    @staticmethod
    def _validate_simulator(mode, attack_type, rows, speed, device) -> None:
        if mode not in _VALID_MODES:
            raise ValueError(f"Invalid mode '{mode}'. Must be one of {_VALID_MODES}")
        if mode in {"attack", "mixed"} and attack_type not in _VALID_ATTACK_TYPES:
            raise ValueError(f"Invalid attack_type '{attack_type}'")
        try:
            rows = int(rows)
        except (TypeError, ValueError):
            raise ValueError("rows must be an integer")
        if not (1 <= rows <= _MAX_ROWS):
            raise ValueError(f"rows must be between 1 and {_MAX_ROWS}")
        try:
            speed = float(speed)
        except (TypeError, ValueError):
            raise ValueError("speed must be a number")
        if not (_SPEED_RANGE[0] <= speed <= _SPEED_RANGE[1]):
            raise ValueError(f"speed must be between {_SPEED_RANGE[0]} and {_SPEED_RANGE[1]}")
        if device not in _VALID_DEVICES:
            raise ValueError(f"Invalid device '{device}'")
