import concurrent.futures
from loguru import logger

from src.dashboard.repositories.ditto_repository import DittoRepository
from src.detection.response import ResponseEngine


class DeviceService:
    """Business logic for device state: listing, detail, and response actions."""

    def __init__(self, ditto_repo: DittoRepository):
        self._repo            = ditto_repo
        self._response_engine = ResponseEngine()

    def get_all(self) -> list[dict]:
        things  = self._repo.get_all_things()
        devices = [self._map_thing(t) for t in things]
        return sorted(devices, key=lambda d: d["id"])

    def get_one(self, device_id: str) -> dict:
        thing = self._repo.get_thing(device_id)
        return self._map_thing_detail(device_id, thing)

    def reset(self, device_id: str) -> dict:
        self._response_engine.reset_device(device_id)
        return {"status": "reset", "device_id": device_id}

    def reset_all(self) -> dict:
        things  = self._repo.get_all_things()
        results = []

        def _do_reset(thing_id: str) -> dict:
            device_id = thing_id.split(":")[-1]
            try:
                self._response_engine.reset_device(device_id)
                return {"device_id": device_id, "ok": True}
            except Exception as e:
                logger.warning(f"Reset failed for {device_id}: {e}")
                return {"device_id": device_id, "ok": False, "error": str(e)}

        with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
            futs = {pool.submit(_do_reset, t["thingId"]) for t in things}
            for fut in concurrent.futures.as_completed(futs, timeout=15):
                results.append(fut.result())

        failed = [r for r in results if not r["ok"]]
        return {"reset": len(results) - len(failed), "failed": len(failed), "details": results}

    # ── Mapping helpers ───────────────────────────────────────────────────────

    @staticmethod
    def _map_thing(thing: dict) -> dict:
        thing_id   = thing.get("thingId", "")
        net_props  = thing.get("features", {}).get("network", {}).get("properties", {})
        attributes = thing.get("attributes", {})
        return {
            "id":          thing_id.split(":")[-1],
            "thing_id":    thing_id,
            "status":      net_props.get("status", "active"),
            "attack_type": net_props.get("attack_type"),
            "confidence":  net_props.get("confidence"),
            "criticality": attributes.get("criticality", "standard"),
            "device_name": attributes.get("device_name"),
            "category":    attributes.get("category", "unidentified"),
        }

    @staticmethod
    def _map_thing_detail(device_id: str, thing: dict) -> dict:
        net_props  = thing.get("features", {}).get("network", {}).get("properties", {})
        attributes = thing.get("attributes", {})
        return {
            "id":               device_id,
            "thing_id":         thing.get("thingId", ""),
            "status":           net_props.get("status", "active"),
            "attack_type":      net_props.get("attack_type"),
            "confidence":       net_props.get("confidence"),
            "mse":              net_props.get("mse"),
            "last_updated":     net_props.get("last_updated"),
            "max_pkt_per_sec":  net_props.get("max_pkt_per_sec"),
            "quarantine_since": net_props.get("quarantine_since"),
            "criticality":      attributes.get("criticality", "standard"),
            "device_name":      attributes.get("device_name"),
            "category":         attributes.get("category", "unidentified"),
        }
