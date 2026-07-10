import socket as _sock
from loguru import logger

from src.dashboard.repositories.ditto_repository import DittoRepository
from src.dashboard.repositories.influx_repository import InfluxRepository
from config.settings import MQTT_BROKER, MQTT_PORT


class HealthService:
    """Aggregates reachability checks for all external services."""

    def __init__(self, ditto_repo: DittoRepository, influx_repo: InfluxRepository):
        self._ditto  = ditto_repo
        self._influx = influx_repo

    def check(self) -> dict:
        services = {
            "ditto":   self._ditto.health_check(),
            "influxdb": self._influx.health_check(),
            "mqtt":    self._check_mqtt(),
        }
        return {"ok": all(v["ok"] for v in services.values()), "services": services}

    @staticmethod
    def _check_mqtt() -> dict:
        try:
            s = _sock.create_connection((MQTT_BROKER, MQTT_PORT), timeout=2)
            s.close()
            return {"ok": True, "detail": f"{MQTT_BROKER}:{MQTT_PORT}"}
        except Exception as e:
            logger.debug(f"MQTT health check failed: {e}")
            return {"ok": False, "detail": str(e)[:80]}
