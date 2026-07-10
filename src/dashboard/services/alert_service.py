from src.dashboard.repositories.influx_repository import InfluxRepository


class AlertService:
    """Maps raw InfluxDB alert records to API-ready dicts."""

    def __init__(self, influx_repo: InfluxRepository):
        self._repo = influx_repo

    def get_recent(self, limit: int = 50) -> list[dict]:
        return [self._map(r) for r in self._repo.get_alerts(limit)]

    @staticmethod
    def _map(record) -> dict:
        v = record.values
        return {
            "time":        str(record.get_time()),
            "device_id":   v.get("device_id", ""),
            "attack_type": v.get("attack_type", ""),
            "action":      v.get("action", ""),
            "confidence":  v.get("confidence", 0),
            "mse":         v.get("mse", 0),
            "total_ms":    v.get("total_ms", 0),
        }
