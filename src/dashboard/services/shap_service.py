import re
from datetime import datetime, timedelta

from src.dashboard.repositories.influx_repository import InfluxRepository

# device_id is interpolated directly into a Flux query string (see
# InfluxRepository.get_shap_latest) — validate the charset here, at the
# HTTP-input boundary, rather than trust it blindly.
_DEVICE_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")

# Alert and its SHAP triple share the exact same write timestamp (see
# detector.py's ts_now / explainer.py's alert_ts) — a couple seconds of
# padding comfortably absorbs clock/precision slack without risking overlap
# with a different alert (ALERT_COOLDOWN_SECONDS is 60s per device).
_ALERT_TIME_PAD = timedelta(seconds=2)

_FEATURE_LABELS: dict[str, str] = {
    "network_packets_all_count":        "Total packet volume",
    "network_packets_src_count":        "Source packet volume",
    "network_packets_dst_count":        "Destination packet volume",
    "network_bytes_all_count":          "Total data volume (bytes)",
    "network_bytes_src_count":          "Source data volume (bytes)",
    "network_bytes_dst_count":          "Destination data volume (bytes)",
    "network_flows_all_count":          "Active flow count",
    "network_flows_src_count":          "Outbound flow count",
    "network_flows_dst_count":          "Inbound flow count",
    "network_tcp-flags_std_deviation":  "TCP flag variability",
    "network_tcp-flags_count":          "TCP flag count",
    "network_ips_all_count":            "Unique IP addresses",
    "network_ips_src_count":            "Unique source IPs",
    "network_ips_dst_count":            "Unique destination IPs",
    "feat_port_mqtt_1883":              "MQTT port (1883) active",
    "feat_port_http_80":                "HTTP port (80) active",
    "feat_port_https_443":              "HTTPS port (443) active",
    "feat_port_ssh_22":                 "SSH port (22) active",
    "feat_port_telnet_23":              "Telnet port (23) active",
    "feat_proto_tcp":                   "TCP protocol present",
    "feat_proto_icmp":                  "ICMP protocol present",
    "feat_proto_mqtt":                  "MQTT protocol present",
    "feat_proto_arp":                   "ARP protocol present",
    "log_data-ranges_std_deviation":    "Sensor reading variability",
    "log_data-ranges_avg":              "Average sensor reading",
    "log_data-ranges_max":              "Peak sensor reading",
    "log_data-ranges_min":              "Min sensor reading",
    "log_messages_count":               "Log message count",
    "log_data-types_count":             "Data type diversity",
    "log_interval-messages":            "Message inter-arrival",
    "feat_sensor_numeric":              "Numeric sensor active",
    "feat_sensor_array":                "Array sensor active",
    "feat_sensor_string":               "String sensor active",
}


def _human_label(name: str) -> str:
    return _FEATURE_LABELS.get(name, name.replace("_", " ").replace("-", " ").title())


class ShapService:
    """Retrieves and formats the latest SHAP attribution from InfluxDB."""

    def __init__(self, influx_repo: InfluxRepository):
        self._repo = influx_repo

    def get_latest(self, device_id: str | None = None, at: str | None = None) -> list[dict]:
        if device_id is not None and not _DEVICE_ID_RE.match(device_id):
            raise ValueError(f"invalid device_id: {device_id!r}")

        at_start = at_stop = None
        if at is not None:
            if device_id is None:
                raise ValueError("'at' requires 'device_id'")
            try:
                # Re-serialize (never pass the raw string through) before it
                # reaches the Flux query — same boundary-validation principle
                # as _DEVICE_ID_RE above, but for a timestamp instead of an id.
                ts = datetime.fromisoformat(at.replace(" ", "T"))
            except ValueError:
                raise ValueError(f"invalid 'at' timestamp: {at!r}")
            at_start = (ts - _ALERT_TIME_PAD).isoformat()
            at_stop  = (ts + _ALERT_TIME_PAD).isoformat()

        records = self._repo.get_shap_latest(device_id, at_start, at_stop)
        rows    = [self._map(r) for r in records]
        return self._dedup_by_rank(rows)[:3]

    @staticmethod
    def _map(record) -> dict:
        v         = record.values
        feat_name = v.get("feature_name", "")
        return {
            "rank":        int(v.get("rank", 0)),
            "feature":     feat_name,
            "human_label": _human_label(feat_name),
            "direction":   v.get("direction", "positive"),
            "attack_type": v.get("attack_type", ""),
            "shap_abs":    round(float(v.get("shap_absval") or 0), 4),
            "shap_pct":    round(float(v.get("shap_pct")    or 0), 1),
            "shap_abspct": round(float(v.get("shap_abspct") or 0), 1),
            "confidence":  round(float(v.get("confidence")   or 0), 4),
        }

    @staticmethod
    def _dedup_by_rank(rows: list[dict]) -> list[dict]:
        seen: set[int] = set()
        result = []
        for row in sorted(rows, key=lambda r: r["rank"]):
            if row["rank"] not in seen:
                seen.add(row["rank"])
                result.append(row)
        return result
