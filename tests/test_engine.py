"""
Tests for DecisionEngine — the config-driven layer on top of topsis.py that
normalizes raw alert signals into [0,1] criteria and maps the resulting
score to a response tier.

Run: pytest tests/test_engine.py -v
"""

import pytest

from src.decision.engine import DecisionEngine


@pytest.fixture(scope="module")
def engine() -> DecisionEngine:
    return DecisionEngine()


def test_benign_does_not_raise(engine):
    """
    XGBoost's 8-class output can legitimately predict "benign" even after
    the LSTM anomaly gate fires (independent models) — this must not crash.
    """
    result = engine.decide(
        attack_type="benign", confidence=0.4, criticality="standard",
        mse=1.5, threshold=1.0,
    )
    assert result.tier == "log_only"


def test_unknown_attack_type_raises_keyerror(engine):
    with pytest.raises(KeyError):
        engine.decide(
            attack_type="not_a_real_attack_type", confidence=0.9,
            criticality="standard", mse=2.0, threshold=1.0,
        )


def test_standard_device_can_reach_isolate_tier(engine):
    """Sanity check: the isolate tier must be reachable at all."""
    result = engine.decide(
        attack_type="ddos", confidence=1.0, criticality="standard",
        mse=1000.0, threshold=1.0,
    )
    assert result.tier == "isolate"


def test_critical_device_cannot_reach_isolate_tier(engine):
    """
    Under the default weights (config/decision_config.yaml), a critical
    device's score is mathematically capped below the isolate bound even
    at the maximum possible values for every criterion that varies per
    alert (confidence=1.0, mse >> threshold, most severe attack type) —
    because device_criticality and false_isolation_cost are both pinned at
    their "critical" map values (1.0/1.0) and false_isolation_cost's weight
    is >= device_criticality's, capping the achievable score.

    This means full auto-isolation of a critical device is structurally
    impossible by construction under these weights, not merely discouraged
    by the human_confirmation_guardrail — the guardrail (response.py) is
    then defense-in-depth against future weight retuning, not the only
    thing preventing this.
    """
    result = engine.decide(
        attack_type="ddos", confidence=1.0, criticality="critical",
        mse=1000.0, threshold=1.0,
    )
    assert result.tier != "isolate"
    assert result.score < 0.80
