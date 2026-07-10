"""
Flask + SocketIO application factory.

Layer wiring (bottom-up):
  Repositories  →  DittoRepository, InfluxRepository
  Services      →  DeviceService, AlertService, ShapService, ProcessService, HealthService
  Routes        →  create_api_blueprint(services...)
  App           →  register blueprint, serve React build, start alert poller
"""

import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent.parent))

from flask import Flask, send_from_directory
from flask_socketio import SocketIO
from flask_cors import CORS
from loguru import logger

from config.settings import (
    DITTO_URL, DITTO_USER, DITTO_PASSWORD, DITTO_NAMESPACE, DITTO_TIMEOUT,
    INFLUX_URL, INFLUX_TOKEN, INFLUX_ORG, INFLUX_BUCKET,
    FLASK_DEBUG,
)

FRONTEND_DIST = Path(__file__).parent / "frontend" / "dist"

socketio = SocketIO(cors_allowed_origins="*", async_mode="threading")


def create_app() -> Flask:
    app = Flask(__name__, static_folder=None)
    app.config["SECRET_KEY"] = "dt-security-dashboard"

    CORS(app)
    socketio.init_app(app)

    # ── Repositories (data access layer) ──────────────────────────────────────
    from src.dashboard.repositories.ditto_repository  import DittoRepository
    from src.dashboard.repositories.influx_repository import InfluxRepository

    ditto_repo  = DittoRepository(DITTO_URL, DITTO_USER, DITTO_PASSWORD, DITTO_NAMESPACE, DITTO_TIMEOUT)
    influx_repo = InfluxRepository(INFLUX_URL, INFLUX_TOKEN, INFLUX_ORG, INFLUX_BUCKET)

    # ── Services (business logic layer) ───────────────────────────────────────
    from src.dashboard.services.device_service  import DeviceService
    from src.dashboard.services.alert_service   import AlertService
    from src.dashboard.services.shap_service    import ShapService
    from src.dashboard.services.process_service import ProcessService
    from src.dashboard.services.health_service  import HealthService

    device_svc  = DeviceService(ditto_repo)
    alert_svc   = AlertService(influx_repo)
    shap_svc    = ShapService(influx_repo)
    health_svc  = HealthService(ditto_repo, influx_repo)
    process_svc = ProcessService(sys.executable, str(Path(__file__).parent.parent.parent), socketio)

    # ── Routes (HTTP translation layer) ───────────────────────────────────────
    from src.dashboard.routes.api import create_api_blueprint
    app.register_blueprint(create_api_blueprint(device_svc, alert_svc, shap_svc, process_svc, health_svc))

    from src.dashboard.routes.socket_events import register_socket_events
    register_socket_events(socketio)

    # ── Background: push new alerts to all connected clients via SocketIO ─────
    _start_alert_poller(influx_repo)

    # ── Static: serve React build ──────────────────────────────────────────────
    if FRONTEND_DIST.exists():
        @app.route("/", defaults={"path": ""})
        @app.route("/<path:path>")
        def serve_react(path):
            target = FRONTEND_DIST / path
            if path and target.exists():
                return send_from_directory(str(FRONTEND_DIST), path)
            return send_from_directory(str(FRONTEND_DIST), "index.html")
    else:
        @app.route("/")
        def no_build():
            return (
                "<h2>Frontend not built.</h2>"
                "<p>Run: <code>cd src/dashboard/frontend && npm run build</code></p>",
                200,
            )

    return app


def _start_alert_poller(influx_repo) -> None:
    """Poll InfluxDB every 1 s; emit new alerts to all SocketIO clients."""
    seen: set[str] = set()

    def _poll():
        try:
            for record in influx_repo.get_alerts(limit=50):
                v      = record.values
                ts     = str(record.get_time())
                device = v.get("device_id_str") or v.get("device_id", "")
                key    = f"{ts}:{device}"
                if key not in seen:
                    seen.add(key)
                    socketio.emit("alert", {
                        "time":        ts,
                        "device_id":   device,
                        "attack_type": v.get("attack_type_str", ""),
                        "action":      v.get("action_str", ""),
                        "confidence":  v.get("confidence", 0),
                        "mse":         v.get("mse", 0),
                        "total_ms":    v.get("total_ms", 0),
                    })
        except Exception as e:
            logger.debug(f"Alert poller error: {e}")

        threading.Timer(1.0, _poll).start()

    threading.Thread(target=_poll, daemon=True).start()
