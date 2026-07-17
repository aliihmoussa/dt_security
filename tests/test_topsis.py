"""
Unit tests for the TOPSIS scoring function and the decision_config.yaml
weight/map invariants it depends on.

Run: pytest tests/test_topsis.py -v
"""

from pathlib import Path

import pytest
import yaml

from src.decision.topsis import topsis_score

CONFIG_PATH = Path(__file__).parent.parent / "config" / "decision_config.yaml"

WEIGHTS = {
    "anomaly_confidence": 0.25,
    "classification_confidence": 0.25,
    "attack_severity": 0.25,
    "device_criticality": 0.15,
    "false_isolation_cost": 0.10,
}
COST_CRITERIA = {"false_isolation_cost"}


def test_all_benefit_max_cost_min_scores_near_one():
    values = {
        "anomaly_confidence": 1.0,
        "classification_confidence": 1.0,
        "attack_severity": 1.0,
        "device_criticality": 1.0,
        "false_isolation_cost": 0.0,   # cost criterion at its best (lowest) value
    }
    score = topsis_score(values, WEIGHTS, COST_CRITERIA)
    assert score == pytest.approx(1.0, abs=1e-9)


def test_all_benefit_min_cost_max_scores_near_zero():
    values = {
        "anomaly_confidence": 0.0,
        "classification_confidence": 0.0,
        "attack_severity": 0.0,
        "device_criticality": 0.0,
        "false_isolation_cost": 1.0,   # cost criterion at its worst (highest) value
    }
    score = topsis_score(values, WEIGHTS, COST_CRITERIA)
    assert score == pytest.approx(0.0, abs=1e-9)


def test_midpoint_scores_near_half():
    values = {name: 0.5 for name in WEIGHTS}
    score = topsis_score(values, WEIGHTS, COST_CRITERIA)
    assert score == pytest.approx(0.5, abs=1e-9)


def test_increasing_cost_criterion_strictly_lowers_score():
    base = {
        "anomaly_confidence": 0.6,
        "classification_confidence": 0.6,
        "attack_severity": 0.6,
        "device_criticality": 0.6,
        "false_isolation_cost": 0.2,
    }
    higher_cost = {**base, "false_isolation_cost": 0.9}
    assert topsis_score(higher_cost, WEIGHTS, COST_CRITERIA) < topsis_score(base, WEIGHTS, COST_CRITERIA)


def test_increasing_benefit_criterion_strictly_raises_score():
    base = {
        "anomaly_confidence": 0.4,
        "classification_confidence": 0.4,
        "attack_severity": 0.4,
        "device_criticality": 0.4,
        "false_isolation_cost": 0.4,
    }
    higher_severity = {**base, "attack_severity": 0.95}
    assert topsis_score(higher_severity, WEIGHTS, COST_CRITERIA) > topsis_score(base, WEIGHTS, COST_CRITERIA)


def _load_decision_config() -> dict:
    return yaml.safe_load(CONFIG_PATH.read_text())


def test_config_weights_sum_to_one():
    cfg = _load_decision_config()
    assert sum(cfg["weights"].values()) == pytest.approx(1.0, abs=1e-6)


def test_config_severity_map_includes_benign():
    """
    XGBoost's 8-class output can legitimately predict "benign" even after
    the LSTM anomaly gate fires (independent models) — a missing key here
    would KeyError in production the first time that happens.
    """
    cfg = _load_decision_config()
    assert "benign" in cfg["attack_severity"]
    assert cfg["attack_severity"]["benign"] == 0.0


def test_criticality_monotonicity_with_config_weights():
    """
    The single most important invariant in this module: holding every other
    criterion fixed, a critical device must score <= a standard device,
    because false_isolation_cost (a cost criterion) must outweigh
    device_criticality (a benefit criterion) net of both being derived from
    the same criticality flag. This does not hold in closed form for every
    point in the 5D space, so it's enforced here rather than just asserted
    in a comment.
    """
    cfg = _load_decision_config()
    weights = cfg["weights"]
    cost_criteria = {"false_isolation_cost"}

    fixed = {
        "anomaly_confidence": 0.7,
        "classification_confidence": 0.85,
        "attack_severity": 0.9,
    }

    def score_for(criticality: str) -> float:
        values = {
            **fixed,
            "device_criticality": cfg["device_criticality"][criticality],
            "false_isolation_cost": cfg["false_isolation_cost"][criticality],
        }
        return topsis_score(values, weights, cost_criteria)

    assert score_for("critical") <= score_for("standard")


def test_config_false_isolation_cost_weight_at_least_criticality_weight():
    """
    Necessary (not sufficient on its own, but load-bearing) condition for
    the monotonicity invariant above to hold across the config's map values.
    """
    cfg = _load_decision_config()
    assert cfg["weights"]["false_isolation_cost"] >= cfg["weights"]["device_criticality"]
