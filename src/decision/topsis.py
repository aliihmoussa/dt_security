"""
TOPSIS with fixed a priori reference solutions (Hwang & Yoon, 1981, adapted
for streaming single-alert scoring).

Classical TOPSIS normalizes criteria and derives ideal-best/ideal-worst from
a *batch* of alternatives ranked against each other — neither step survives
a single streaming alert. Here every criterion is pre-scaled to a
theoretically-bounded [0, 1] by the caller (see src/decision/engine.py), and
the ideal-best/ideal-worst are frozen at the weighted extremes of that bound
(0 and w_j) rather than recomputed per event. This mirrors the codebase's
existing frozen-threshold pattern: THRESHOLD_PCT (config/settings.py) computes
the LSTM anomaly threshold once offline and freezes it into models/threshold.npy
for streaming inference, never recomputed per-event.
"""


def topsis_score(
    values: dict[str, float],
    weights: dict[str, float],
    cost_criteria: set[str],
) -> float:
    """
    Return the TOPSIS closeness coefficient C in [0, 1]: distance to the
    fixed ideal-worst corner over the sum of distances to both fixed
    corners. C -> 1 means the alert looks like the worst-case (most
    alarming) reference point; C -> 0 means it looks like the best-case
    (safest) reference point.

    `values` must already be normalized to [0, 1] for every key in `weights`.
    `cost_criteria` names the subset of criteria where a HIGHER value should
    pull the score DOWN (e.g. false_isolation_cost) — all other criteria are
    treated as "benefit" criteria where a higher value pulls the score UP.
    """
    d_plus_sq = 0.0
    d_minus_sq = 0.0
    for name, w in weights.items():
        v = values[name] * w
        if name in cost_criteria:
            ideal_best, ideal_worst = 0.0, w
        else:
            ideal_best, ideal_worst = w, 0.0
        d_plus_sq += (v - ideal_best) ** 2
        d_minus_sq += (v - ideal_worst) ** 2

    d_plus = d_plus_sq ** 0.5
    d_minus = d_minus_sq ** 0.5
    if d_plus + d_minus == 0:
        return 0.5
    return d_minus / (d_plus + d_minus)
