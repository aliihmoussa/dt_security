"""
Graduated autonomous response engine.

Takes (attack_type, confidence, device_id) → executes Ditto REST action.
All Ditto state is written to the `network` feature of the Thing.

Actions:
    rate_limit   → set status="rate_limited", max_pkt_per_sec=100
    lock_mqtt    → set status="lock_mqtt"  (Ditto marks cred locked; operator must rotate)
    blocked      → set status="blocked"    (simulator checks this and stops publishing)
    quarantine   → set status="quarantine" + flag quarantine_since timestamp
    alert_only   → no Ditto write; log only

Human confirmation required for (dos|ddos, critical) — fires alert_only until
an operator ACKs via /api/2/things/{id}/features/network/properties/status PUT.
"""

import time
import requests
from datetime import datetime, timezone
from loguru import logger

from config.settings import (
    DITTO_URL, DITTO_USER, DITTO_PASSWORD, DITTO_NAMESPACE,
    DITTO_TIMEOUT, RESPONSE_MATRIX, HUMAN_CONFIRMATION_REQUIRED,
    CONFIDENCE_THRESHOLD, RATE_LIMIT_PPS, MQTT_QOS_BY_ACTION,
    MQTT_QOS_TELEMETRY,
)

AUTH    = (DITTO_USER, DITTO_PASSWORD)
HEADERS = {"Content-Type": "application/json"}


class ResponseEngine:

    def __init__(self) -> None:
        self._pending_human: set[str] = set()

    def decide(
        self,
        device_id: str,
        attack_type: str,
        confidence: float,
        criticality: str,
    ) -> str:
        """
        Return the action string and execute it against Ditto.
        Returns the action taken (string).
        """
        if confidence < CONFIDENCE_THRESHOLD:
            logger.warning(
                f"[{device_id}] Low confidence {confidence:.2f} for {attack_type} "
                f"— alert only (human-in-the-loop)"
            )
            self._write_alert_only(device_id, attack_type, confidence)
            return "alert_only"

        key    = (attack_type.lower(), criticality.lower())
        action = RESPONSE_MATRIX.get(key, "alert_only")

        if key in HUMAN_CONFIRMATION_REQUIRED and device_id not in self._pending_human:
            logger.warning(
                f"[{device_id}] {attack_type} on CRITICAL device — "
                f"human confirmation required. Downgrading to rate_limit."
            )
            self._pending_human.add(device_id)
            action = "rate_limit"

        logger.info(
            f"[{device_id}] {attack_type} conf={confidence:.3f} "
            f"criticality={criticality} → action={action}"
        )
        self._execute(device_id, action, attack_type, confidence)
        return action

    def acknowledge(self, device_id: str) -> None:
        """Operator ACK for human-confirmation devices."""
        self._pending_human.discard(device_id)

    def _execute(
        self,
        device_id: str,
        action: str,
        attack_type: str,
        confidence: float,
    ) -> None:
        now = datetime.now(timezone.utc).isoformat()

        qos = MQTT_QOS_BY_ACTION.get(action, MQTT_QOS_TELEMETRY)

        base_props: dict = {
            "attack_type":  attack_type,
            "confidence":   round(confidence, 4),
            "last_updated": now,
            "mqtt_qos":     qos,
        }

        if action == "rate_limit":
            props = {**base_props, "status": "rate_limited", "max_pkt_per_sec": RATE_LIMIT_PPS}

        elif action == "lock_mqtt":
            props = {**base_props, "status": "lock_mqtt", "max_pkt_per_sec": RATE_LIMIT_PPS}

        elif action == "blocked":
            props = {**base_props, "status": "blocked"}

        elif action == "quarantine":
            props = {**base_props, "status": "quarantine", "quarantine_since": now}

        else:  # alert_only
            self._write_alert_only(device_id, attack_type, confidence)
            return

        self._put_network_properties(device_id, props)
        logger.debug(f"[{device_id}] MQTT QoS elevated to {qos} (action={action})")

    def _write_alert_only(self, device_id: str, attack_type: str, confidence: float) -> None:
        props = {
            "attack_type":  attack_type,
            "confidence":   round(confidence, 4),
            "last_updated": datetime.now(timezone.utc).isoformat(),
        }
        self._put_network_properties(device_id, props)

    def _put_network_properties(self, device_id: str, props: dict) -> None:
        thing_id = f"{DITTO_NAMESPACE}:{device_id}"
        url      = f"{DITTO_URL}/api/2/things/{thing_id}/features/network/properties"
        try:
            r = requests.put(
                url, auth=AUTH, headers=HEADERS, json=props, timeout=DITTO_TIMEOUT
            )
            if r.status_code not in (200, 201, 204):
                logger.error(f"Ditto PUT failed {r.status_code}: {r.text[:200]}")
        except requests.RequestException as e:
            logger.error(f"Ditto PUT error for {device_id}: {e}")

    def get_device_status(self, device_id: str) -> str:
        """Return current status string from Ditto, or 'active' on failure."""
        thing_id = f"{DITTO_NAMESPACE}:{device_id}"
        url      = f"{DITTO_URL}/api/2/things/{thing_id}/features/network/properties/status"
        try:
            r = requests.get(url, auth=AUTH, timeout=DITTO_TIMEOUT)
            if r.status_code == 200:
                return r.text.strip('"')
        except requests.RequestException:
            pass
        return "active"

    def reset_device(self, device_id: str) -> None:
        """Reset device to active status (e.g. after incident resolved)."""
        props = {
            "status":          "active",
            "attack_type":     None,
            "confidence":      None,
            "mse":             None,
            "max_pkt_per_sec": None,
            "mqtt_qos":        MQTT_QOS_TELEMETRY,
            "last_updated":    datetime.now(timezone.utc).isoformat(),
        }
        self._put_network_properties(device_id, props)
        self._pending_human.discard(device_id)
        logger.info(f"[{device_id}] Reset to active (mqtt_qos restored to {MQTT_QOS_TELEMETRY}).")
