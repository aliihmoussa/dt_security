"""
Graduated autonomous response engine.

Takes (attack_type, confidence, device_id, criticality, mse, threshold) →
scores the alert via a multi-criteria TOPSIS decision engine
(src/decision/engine.py) → executes Ditto REST action.
All Ditto state is written to the `network` feature of the Thing.

Actions:
    rate_limit   → set status="rate_limited", max_pkt_per_sec=100
    lock_mqtt    → set status="lock_mqtt"  (Ditto marks cred locked; operator must rotate)
    blocked      → set status="blocked"    (simulator checks this and stops publishing)
    quarantine   → set status="quarantine" + flag quarantine_since timestamp
    alert_only   → no Ditto write; log only
    log_only     → no Ditto write, no InfluxDB write here (detector.py already
                   unconditionally logs every decision to InfluxDB)

Human confirmation required for (dos|ddos, critical): the TOPSIS score alone
does not guarantee this combination stays below "isolate", so it is enforced
as a categorical guardrail (config/decision_config.yaml:
human_confirmation_guardrail) layered after the graded score — downgrades to
alert_human/rate_limit until an operator ACKs via acknowledge(device_id).

RESPONSE_MATRIX / HUMAN_CONFIRMATION_REQUIRED / CONFIDENCE_THRESHOLD below are
retained only for legacy_decide(), used by src/training/evaluate_decision.py
for the before/after tier-shift comparison — they are no longer read by the
live decision path (see config/settings.py for the same note).
"""

import time
import requests
import yaml
from dataclasses import dataclass
from datetime import datetime, timezone
from loguru import logger

from config.settings import (
    DITTO_URL, DITTO_USER, DITTO_PASSWORD, DITTO_NAMESPACE,
    DITTO_TIMEOUT, RESPONSE_MATRIX, HUMAN_CONFIRMATION_REQUIRED,
    CONFIDENCE_THRESHOLD, RATE_LIMIT_PPS, MQTT_QOS_BY_ACTION,
    MQTT_QOS_TELEMETRY,
)
from src.decision.engine import DecisionEngine, DEFAULT_CONFIG_PATH

AUTH    = (DITTO_USER, DITTO_PASSWORD)
HEADERS = {"Content-Type": "application/json"}


@dataclass
class ResponseResult:
    action: str
    tier: str
    score: float


def legacy_decide(attack_type: str, confidence: float, criticality: str) -> str:
    """
    Pre-TOPSIS decision logic, frozen verbatim (minus device_id-keyed
    pending-human bookkeeping, which never changes the returned action —
    RESPONSE_MATRIX already maps (dos|ddos, critical) to "rate_limit", so the
    guardrail's only live effect in the original code was logging/bookkeeping).
    Used only by src/training/evaluate_decision.py for the before/after
    tier-shift comparison; not called from the live path.
    """
    if confidence < CONFIDENCE_THRESHOLD:
        return "alert_only"
    key = (attack_type.lower(), criticality.lower())
    action = RESPONSE_MATRIX.get(key, "alert_only")
    if key in HUMAN_CONFIRMATION_REQUIRED:
        action = "rate_limit"
    return action


class ResponseEngine:

    def __init__(self) -> None:
        self._pending_human: set[str] = set()
        self._decision = DecisionEngine()
        cfg = yaml.safe_load(DEFAULT_CONFIG_PATH.read_text())
        self._tier_action_map = cfg["tier_action_map"]
        self._guardrail = cfg["human_confirmation_guardrail"]

    def resolve(
        self,
        device_id: str,
        attack_type: str,
        confidence: float,
        criticality: str,
        mse: float,
        threshold: float,
    ) -> ResponseResult:
        """
        Pure decision resolution: score the alert via the TOPSIS decision
        engine and apply the human-confirmation guardrail — no Ditto/InfluxDB
        side effects. Used by decide() (live path) and by
        src/training/evaluate_decision.py (offline batch replay, where
        calling decide() directly would fire real HTTP requests at Ditto
        for every test row).
        """
        result = self._decision.decide(
            attack_type=attack_type,
            confidence=confidence,
            criticality=criticality,
            mse=mse,
            threshold=threshold,
        )
        tier   = result.tier
        action = self._action_for_tier(tier, attack_type)

        g = self._guardrail
        guardrail_applies = (
            tier == "isolate"
            and attack_type.lower() in g["attack_types"]
            and criticality.lower() == g["criticality"]
        )
        if guardrail_applies:
            if device_id not in self._pending_human:
                logger.warning(
                    f"[{device_id}] {attack_type} on CRITICAL device — "
                    f"human confirmation required. Downgrading to {g['force_tier']}."
                )
                self._pending_human.add(device_id)
            tier   = g["force_tier"]
            action = g["force_action"]

        return ResponseResult(action=action, tier=tier, score=result.score)

    def decide(
        self,
        device_id: str,
        attack_type: str,
        confidence: float,
        criticality: str,
        mse: float,
        threshold: float,
    ) -> ResponseResult:
        """
        Resolve the decision (see resolve()), execute the resulting action
        against Ditto, and return the full result (action, tier, score).
        """
        result = self.resolve(device_id, attack_type, confidence, criticality, mse, threshold)
        logger.info(
            f"[{device_id}] {attack_type} conf={confidence:.3f} criticality={criticality} "
            f"score={result.score:.3f} tier={result.tier} → action={result.action}"
        )
        self._execute(device_id, result.action, attack_type, confidence)
        return result

    def _action_for_tier(self, tier: str, attack_type: str) -> str:
        mapping = self._tier_action_map[tier]
        if isinstance(mapping, dict):
            return mapping["overrides"].get(attack_type.lower(), mapping["default"])
        return mapping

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

        elif action == "log_only":
            # No Ditto write at all — detector.py already unconditionally
            # writes every decision (tier, score, mse, confidence) to
            # InfluxDB regardless of action, so the "log" requirement is
            # already satisfied structurally.
            logger.info(f"[{device_id}] log_only — no Ditto write.")
            return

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
