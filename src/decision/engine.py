"""
DecisionEngine — scores a confirmed anomaly on 5 criteria via TOPSIS and
maps the resulting score to a graded response tier.

Read-only after construction (config loaded once in __init__), so it is
safe to call from multiple threads without locking as long as callers don't
mutate the returned DecisionResult.criteria dict in place.
"""

from dataclasses import dataclass
from pathlib import Path

import yaml

from config.settings import ROOT_DIR
from src.decision.topsis import topsis_score

DEFAULT_CONFIG_PATH = ROOT_DIR / "config" / "decision_config.yaml"

# Ordered highest-severity-tier-first; DecisionEngine relies on the config's
# own key order (isolate, throttle, alert_human, log_only) at runtime, this
# tuple only documents the expected shape.
_EXPECTED_TIERS = ("isolate", "throttle", "alert_human", "log_only")

_COST_CRITERIA = {"false_isolation_cost"}


@dataclass
class DecisionResult:
    tier: str
    score: float
    criteria: dict[str, float]


class DecisionEngine:
    def __init__(self, config_path: Path = DEFAULT_CONFIG_PATH) -> None:
        cfg = yaml.safe_load(Path(config_path).read_text())

        weights = cfg["weights"]
        weight_sum = sum(weights.values())
        if abs(weight_sum - 1.0) > 1e-6:
            raise ValueError(
                f"decision_config.yaml weights must sum to 1.0, got {weight_sum}"
            )

        self._weights = weights
        self._cost_criteria = _COST_CRITERIA
        self._clip = cfg["anomaly_confidence_clip"]
        self._severity_map = cfg["attack_severity"]
        self._criticality_map = cfg["device_criticality"]
        self._cost_map = cfg["false_isolation_cost"]
        self._tier_bounds = cfg["tier_bounds"]

    def decide(
        self,
        *,
        attack_type: str,
        confidence: float,
        criticality: str,
        mse: float,
        threshold: float,
    ) -> DecisionResult:
        anomaly_conf = min(mse / threshold, self._clip) / self._clip if threshold else 0.0
        attack_key = attack_type.lower()
        crit_key = criticality.lower()

        if attack_key not in self._severity_map:
            raise KeyError(
                f"attack_severity map in decision_config.yaml has no entry for "
                f"attack_type={attack_key!r} — add it explicitly rather than "
                f"silently defaulting."
            )

        values = {
            "anomaly_confidence": anomaly_conf,
            "classification_confidence": confidence,
            "attack_severity": self._severity_map[attack_key],
            "device_criticality": self._criticality_map[crit_key],
            "false_isolation_cost": self._cost_map[crit_key],
        }

        score = topsis_score(values, self._weights, self._cost_criteria)
        tier = self._tier_for(score)
        return DecisionResult(tier=tier, score=score, criteria=values)

    def _tier_for(self, score: float) -> str:
        for tier, bound in self._tier_bounds.items():
            if score >= bound:
                return tier
        return "log_only"
