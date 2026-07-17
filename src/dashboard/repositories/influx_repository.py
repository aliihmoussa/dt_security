from influxdb_client import InfluxDBClient
from loguru import logger


class InfluxRepository:
    """Singleton InfluxDB client.  All Flux queries live here — nowhere else."""

    def __init__(self, url: str, token: str, org: str, bucket: str):
        self._client    = InfluxDBClient(url=url, token=token, org=org)
        self._query_api = self._client.query_api()
        self._org       = org
        self._bucket    = bucket

    # ── Domain queries ────────────────────────────────────────────────────────

    def get_alerts(self, limit: int = 50) -> list:
        flux = f"""
from(bucket: "{self._bucket}")
  |> range(start: -30m)
  |> filter(fn: (r) => r._measurement == "alerts")
  |> pivot(rowKey: ["_time"], columnKey: ["_field"], valueColumn: "_value")
  |> group()
  |> sort(columns: ["_time"], desc: true)
  |> limit(n: {limit})
"""
        return self._query(flux)

    def get_shap_latest(
        self, device_id: str | None = None, at_start: str | None = None, at_stop: str | None = None,
    ) -> list:
        # Each alert writes exactly 4 fields × 3 ranks = 12 records sharing
        # the same nanosecond timestamp.  tail(n:12) pins to the latest alert
        # regardless of how many attack_types exist in the window.
        # When device_id is given, the extra filter runs before group()/tail()
        # so tail(n:12) pins to that device's latest alert instead of the
        # global latest — device_id is already a tag on every shap_values point.
        #
        # When at_start/at_stop are given (a tight window around one alert's
        # exact write timestamp — alert and SHAP share the same ts_now, see
        # detector.py/explainer.py), the range clause itself isolates that
        # single alert's 12 points, so tail(n:12) is skipped rather than
        # risking it pinning to a *later* alert that also falls in -30m.
        device_filter = (
            f'\n  |> filter(fn: (r) => r.device_id == "{device_id}")' if device_id else ""
        )
        if at_start and at_stop:
            range_clause = f'range(start: {at_start}, stop: {at_stop})'
            tail_clause  = ""
        else:
            range_clause = "range(start: -30m)"
            tail_clause  = "\n  |> tail(n: 12)"
        flux = f"""
from(bucket: "{self._bucket}")
  |> {range_clause}
  |> filter(fn: (r) => r._measurement == "shap_values")
  |> filter(fn: (r) => r._field == "shap_abspct" or r._field == "shap_pct"
        or r._field == "shap_absval" or r._field == "confidence"){device_filter}
  |> group()
  |> sort(columns: ["_time"], desc: false){tail_clause}
  |> pivot(
       rowKey:      ["rank", "feature_name", "direction", "attack_type", "device_id"],
       columnKey:   ["_field"],
       valueColumn: "_value"
     )
  |> sort(columns: ["rank"])
"""
        return self._query(flux)

    # ── Health ────────────────────────────────────────────────────────────────

    def health_check(self) -> dict:
        try:
            result = self._client.health()
            ok = result.status == "pass"
            return {"ok": ok, "detail": result.status}
        except Exception as e:
            logger.debug(f"InfluxDB health check failed: {e}")
            return {"ok": False, "detail": str(e)[:80]}

    # ── Lifecycle ─────────────────────────────────────────────────────────────

    def close(self) -> None:
        self._client.close()

    # ── Internal ──────────────────────────────────────────────────────────────

    def _query(self, flux: str) -> list:
        tables  = self._query_api.query(flux, org=self._org)
        records = []
        for table in tables:
            records.extend(table.records)
        return records
