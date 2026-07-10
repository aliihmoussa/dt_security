import requests
from loguru import logger


class DittoRepository:
    """Raw HTTP access to Eclipse Ditto.  No business logic — just I/O."""

    def __init__(self, url: str, user: str, password: str, namespace: str, timeout: int = 5):
        self._base      = url
        self._ns        = namespace
        self._timeout   = timeout
        self._session   = requests.Session()
        self._session.auth = (user, password)

    # ── Read ──────────────────────────────────────────────────────────────────

    def get_all_things(self, limit: int = 200) -> list[dict]:
        r = self._session.get(
            f"{self._base}/api/2/things",
            params={"limit": limit, "option": f"size({limit})"},
            timeout=self._timeout,
        )
        r.raise_for_status()
        return r.json()

    def get_thing(self, device_id: str) -> dict:
        r = self._session.get(self._thing_url(device_id), timeout=self._timeout)
        r.raise_for_status()
        return r.json()

    # ── Write ─────────────────────────────────────────────────────────────────

    def patch_feature_properties(self, device_id: str, feature: str, properties: dict) -> None:
        r = self._session.patch(
            f"{self._thing_url(device_id)}/features/{feature}/properties",
            json=properties,
            timeout=self._timeout,
        )
        r.raise_for_status()

    # ── Health ────────────────────────────────────────────────────────────────

    def health_check(self) -> dict:
        try:
            r = self._session.get(
                f"{self._base}/api/2/things",
                params={"limit": 1},
                timeout=3,
            )
            return {"ok": r.status_code < 400, "detail": f"HTTP {r.status_code}"}
        except Exception as e:
            logger.debug(f"Ditto health check failed: {e}")
            return {"ok": False, "detail": str(e)[:80]}

    # ── Lifecycle ─────────────────────────────────────────────────────────────

    def close(self) -> None:
        self._session.close()

    # ── Internal ──────────────────────────────────────────────────────────────

    def _thing_url(self, device_id: str) -> str:
        return f"{self._base}/api/2/things/{self._ns}:{device_id}"
