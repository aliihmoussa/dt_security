"""
REST API blueprint — HTTP translation only.

All business logic lives in src/dashboard/services/.
All data access lives in src/dashboard/repositories/.
This file maps HTTP verbs → service calls and converts exceptions to status codes.
"""

from pathlib import Path

from flask import Blueprint, jsonify, request
from loguru import logger

from src.dashboard.services.device_service  import DeviceService
from src.dashboard.services.alert_service   import AlertService
from src.dashboard.services.shap_service    import ShapService
from src.dashboard.services.process_service import ProcessService
from src.dashboard.services.health_service  import HealthService


def create_api_blueprint(
    device_svc:  DeviceService,
    alert_svc:   AlertService,
    shap_svc:    ShapService,
    process_svc: ProcessService,
    health_svc:  HealthService,
) -> Blueprint:
    api_bp = Blueprint("api", __name__, url_prefix="/api")

    # ── Health ────────────────────────────────────────────────────────────────

    @api_bp.get("/health")
    def health():
        return jsonify(health_svc.check())

    # ── Devices ───────────────────────────────────────────────────────────────

    @api_bp.get("/devices")
    def get_devices():
        try:
            return jsonify(device_svc.get_all())
        except Exception as e:
            logger.error(f"GET /devices — {e}")
            return jsonify({"error": "Failed to fetch devices"}), 502

    @api_bp.get("/devices/<device_id>")
    def get_device(device_id: str):
        try:
            return jsonify(device_svc.get_one(device_id))
        except Exception as e:
            logger.error(f"GET /devices/{device_id} — {e}")
            return jsonify({"error": "Device not found"}), 502

    # ── Alerts ────────────────────────────────────────────────────────────────

    @api_bp.get("/alerts")
    def get_alerts():
        try:
            return jsonify(alert_svc.get_recent())
        except Exception as e:
            logger.error(f"GET /alerts — {e}")
            return jsonify({"error": "Failed to fetch alerts"}), 502

    # ── SHAP ──────────────────────────────────────────────────────────────────

    @api_bp.get("/shap")
    def get_shap():
        device_id = request.args.get("device_id")
        at        = request.args.get("at")
        try:
            return jsonify(shap_svc.get_latest(device_id, at))
        except ValueError as e:
            return jsonify({"error": str(e)}), 400
        except Exception as e:
            logger.error(f"GET /shap — {e}")
            return jsonify({"error": "Failed to fetch SHAP data"}), 502

    # ── Simulator ─────────────────────────────────────────────────────────────

    @api_bp.post("/simulate")
    def start_simulate():
        body = request.get_json(force=True, silent=True) or {}
        try:
            return jsonify(process_svc.start_simulator(body))
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 409
        except ValueError as e:
            return jsonify({"error": str(e)}), 400
        except Exception as e:
            logger.error(f"POST /simulate — {e}")
            return jsonify({"error": "Failed to start simulator"}), 500

    @api_bp.post("/simulate/stop")
    def stop_simulate():
        return jsonify(process_svc.stop_simulator())

    @api_bp.get("/simulate/status")
    def simulate_status():
        return jsonify({"running": process_svc.simulator_running()})

    # ── Detector ──────────────────────────────────────────────────────────────

    @api_bp.post("/detect/start")
    def start_detector():
        try:
            return jsonify(process_svc.start_detector())
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 409
        except Exception as e:
            logger.error(f"POST /detect/start — {e}")
            return jsonify({"error": "Failed to start detector"}), 500

    @api_bp.post("/detect/stop")
    def stop_detector():
        return jsonify(process_svc.stop_detector())

    @api_bp.get("/detect/status")
    def detector_status():
        return jsonify({"running": process_svc.detector_running()})

    # ── Reset ─────────────────────────────────────────────────────────────────

    @api_bp.post("/reset/<device_id>")
    def reset_device(device_id: str):
        try:
            return jsonify(device_svc.reset(device_id))
        except Exception as e:
            logger.error(f"POST /reset/{device_id} — {e}")
            return jsonify({"error": str(e)}), 502

    @api_bp.post("/reset-all")
    def reset_all():
        try:
            return jsonify(device_svc.reset_all())
        except Exception as e:
            logger.error(f"POST /reset-all — {e}")
            return jsonify({"error": str(e)}), 502

    # ── Scripts ───────────────────────────────────────────────────────────────

    @api_bp.get("/scripts")
    def list_scripts():
        return jsonify(process_svc.list_scripts())

    @api_bp.post("/scripts/<key>/run")
    def run_script(key: str):
        body = request.get_json(force=True, silent=True) or {}
        try:
            return jsonify(process_svc.run_script(key, body.get("params", {})))
        except KeyError as e:
            return jsonify({"error": str(e)}), 404
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 409
        except Exception as e:
            logger.error(f"POST /scripts/{key}/run — {e}")
            return jsonify({"error": "Failed to run script"}), 500

    @api_bp.post("/scripts/<key>/stop")
    def stop_script(key: str):
        try:
            return jsonify(process_svc.stop_script(key))
        except KeyError as e:
            return jsonify({"error": str(e)}), 404

    @api_bp.get("/scripts/<key>/status")
    def script_status(key: str):
        try:
            return jsonify({"running": process_svc.script_running(key)})
        except KeyError as e:
            return jsonify({"error": str(e)}), 404

    @api_bp.get("/scripts/threshold_sweep/results")
    def threshold_sweep_results():
        import json as _json
        from config.settings import RESULTS_DIR
        path = Path(RESULTS_DIR) / "evaluation" / "threshold_sweep.json"
        if not path.exists():
            return jsonify({"error": "not_found"}), 404
        try:
            return jsonify(_json.loads(path.read_text()))
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    @api_bp.get("/scripts/benchmark/results")
    def benchmark_results():
        try:
            from config.settings import RESULTS_DIR
            path = Path(RESULTS_DIR) / "evaluation" / "latency_benchmark.json"
            if not path.exists():
                return jsonify({"error": "not_found"}), 404
            import json as _json
            return jsonify(_json.loads(path.read_text()))
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    return api_bp
