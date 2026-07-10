# IIoT IDS — Clarifications & Concepts

Answers to questions that came up during development. Use this as a quick reference.

---

## 1. Why do repeated alerts fire for the same ongoing attack?

**Question:** The detector keeps triggering RECON alerts every few seconds even though it is the same attack.

**Answer:** The `CONSECUTIVE_WINDOWS` counter resets to 0 after each confirmed alert. When the attack is still ongoing the next two anomaly windows immediately satisfy the threshold again, generating another alert. This creates a loop:

```
window 1/2 anomaly → window 2/2 anomaly → CONFIRMED → reset counter to 0
window 1/2 anomaly → window 2/2 anomaly → CONFIRMED → reset counter to 0
...
```

**Fix applied (`src/detection/detector.py`):** A per-device cooldown of 60 seconds (`ALERT_COOLDOWN_SECONDS = 60`). After the first confirmed alert for a device, any subsequent confirmation within 60 seconds is suppressed silently. The next alert fires after the cooldown expires.

```python
last_alert = self._last_alert.get(device_id)
if last_alert and (ts_now - last_alert).total_seconds() < ALERT_COOLDOWN_SECONDS:
    return   # suppressed — still in cooldown window
self._last_alert[device_id] = ts_now
```

---

## 2. Why does MSE change between anomaly windows?

**Question:** The logs show different MSE values (0.9978, 0.9718, 1.1299, …) for the same device during what appears to be one ongoing attack. Why is it not constant?

**Answer:** The LSTM autoencoder does not evaluate a fixed snapshot. It uses a **sliding window** of the last 30 rows from InfluxDB. Every new MQTT message:

1. Adds one new row to the tail of the window.
2. Drops the oldest row from the head.
3. Recomputes MSE on the new 30-row window.

During the early phase of an attack, the window still contains benign rows from the warmup. As more attack rows enter the window, the reconstruction error generally rises. Because real network traffic is naturally variable (packet counts fluctuate, TCP flags vary), the MSE fluctuates rather than rising smoothly.

**Borderline example:** At 19:07:18 MSE=0.9569, which is exactly equal to the threshold. The check is `mse < threshold` (strict less-than), so 0.9569 < 0.9569 is `False` — it is still treated as an anomaly. This is a borderline window.

---

## 3. Why is confidence "low" and what does "alert only" mean?

**Question:** The detector logs `Low confidence 0.86 for bruteforce — alert only (human-in-the-loop)`. Why is 86% considered low?

**Answer:** There are two separate thresholds in this system:

| Threshold | Value | Purpose |
|---|---|---|
| LSTM MSE threshold | 0.9569 | Gate 1 — anomaly vs. benign |
| `CONFIDENCE_THRESHOLD` | 0.90 | Gate 2 — automate response vs. defer |

XGBoost outputs a probability distribution over 8 classes. A confidence of 0.856 means XGBoost is 85.6% sure the traffic is bruteforce and 14.4% is spread across other classes (likely `recon` or `dos`, which share port-scanning patterns with bruteforce).

Because 0.856 < 0.90, the graduated response engine refuses to take an automated action that could be wrong — no `lock_mqtt`, no `rate_limit`. It logs an alert only and waits for a human decision. This prevents false positives from triggering device lockouts.

**Why is 0.90 the cutoff?** It was chosen because actions like `lock_mqtt` on a critical IIoT sensor (e.g., a temperature controller) are disruptive and hard to reverse. Below 90% the model is not confident enough to act autonomously.

**Typical confidence values by attack type (from test set):**

| Attack | Typical confidence |
|---|---|
| DDoS | 0.97–1.00 |
| DoS | 0.93–0.99 |
| Malware | 0.91–0.98 |
| Bruteforce | 0.82–0.95 (more overlap with recon) |
| Recon | 0.88–0.97 |

---

## 4. How do I read SHAP values?

**Question:** I know SHAP is responsible for explainability but I can't understand what a SHAP plot is actually telling me.

### The core idea

Every model prediction can be decomposed as:

```
f(x) = base_value + SHAP_1 + SHAP_2 + ... + SHAP_83
```

- `base_value` — the model's average output across all training samples (the baseline before looking at any feature).
- `SHAP_i` — the **credit** given to feature i for this specific prediction.

SHAP values come from cooperative game theory (Shapley values). The idea: imagine 83 features as 83 players cooperating to make a prediction. Each player's Shapley value is the average marginal contribution they add across every possible ordering of players joining the coalition. This guarantees **fair credit attribution** — no feature gets credit for what another feature did.

### Sign and magnitude

| SHAP value | Meaning |
|---|---|
| Large positive (+0.72) | This feature strongly **pushed the score toward** the predicted class |
| Large negative (−0.42) | This feature strongly **pushed the score away from** the predicted class |
| Near zero (±0.02) | This feature had almost no influence on this prediction |

Example for a DDoS alert:

```
base_value          = −1.20   (model's baseline log-odds for DDoS)
network_packets_all_count  = +0.71   ← very high packet count is the main driver
network_tcp-flags_std_deviation = +0.30  ← erratic TCP flags
network_packets_dst_count  = +0.19   ← concentrated destination traffic

f(x) = −1.20 + 0.71 + 0.30 + 0.19 + (tiny contributions from other 80 features)
     ≈ 0.00 → softmax → 97% DDoS
```

### What the SHAP panel shows

The dashboard shows the top-3 features by absolute SHAP value for the most recent alert:

- **Bar width** — relative importance (how much this feature contributed compared to the other top-3).
- **Color** — direction (green = pushes toward the predicted class, red = pushes away).
- **Percentage** — the feature's share of the total absolute SHAP magnitude across the top-3.

### Why does it matter for the paper?

SHAP provides the **explainability** required by IEEE reviewers for an anomaly detection system deployed on real hardware. Instead of just "DDoS detected", the system can say "DDoS detected because: packet volume is 8× normal (71%), TCP flags are erratic (30%), and traffic is concentrated on a single destination IP (19%)". This is the key differentiator from a black-box model.

### Common misreadings to avoid

| Misreading | Correct interpretation |
|---|---|
| "Negative SHAP = feature is bad" | Negative SHAP means this feature pushed **against** the predicted class — it is evidence for another class |
| "The feature with highest SHAP is always the most important globally" | SHAP values are **local** (per prediction). A feature can be top-1 for one alert and irrelevant for another |
| "SHAP values sum to the prediction probability" | They sum to `f(x) − base_value`, which is the log-odds margin, not a probability |

---

## 5. Why did the SHAP panel show each feature twice?

**Question:** The ShapPanel showed 6 rows instead of 3 — every feature appeared twice, one with the correct bar width and one at 0%.

**Root cause:** The Flux query in `/api/shap` grouped by `["rank", "feature_name", "direction", "attack_type", "device_id"]` before calling `last()`. In InfluxDB, each field is stored in a separate internal table keyed by `_field`. Without `_field` in the group key, `last()` picked only **one** field record per rank and discarded the other three (`shap_abspct`, `shap_pct`, etc.). The subsequent `pivot` then created two rows per rank: one with the surviving field value and one with nulls (displayed as 0%).

**Fix (`src/dashboard/routes/api.py`):**
1. Added `"_field"` to the group columns so `last()` returns one record per `(rank, _field)` combination — all 4 float fields are preserved.
2. Removed `_time` from the pivot `rowKey` to avoid nanosecond-level timestamp mismatches creating extra rows.
3. Added Python-level deduplication by rank as a safety net.

```flux
|> group(columns: ["rank", "feature_name", "direction", "attack_type", "device_id", "_field"])
|> last()
|> group()
|> pivot(
     rowKey:    ["rank", "feature_name", "direction", "attack_type", "device_id"],
     columnKey: ["_field"],
     valueColumn: "_value"
   )
```

---

## 6. Is the cooldown working even when I see "2/2" in the logs?

**Question:** After the first ANOMALY CONFIRMED, I still see "anomaly window 2/2" in the logs but no second ANOMALY CONFIRMED. Is the cooldown broken?

**Answer:** No — the cooldown is working correctly. The flow is:

```
consecutive reaches 2/2 → code enters ANOMALY CONFIRMED block
→ resets consecutive to 0
→ checks cooldown → still within 60s → returns silently (DEBUG level)
```

Because the suppression log line is at `DEBUG` level and your terminal runs at `INFO`, you see the `2/2` line but not the "alert suppressed (cooldown 60s)" message. The Ditto action and InfluxDB alert write are both skipped. The second real alert fires 60 seconds after the first.

To confirm, run with `--log-level DEBUG`:

```bash
python -m src.detection.detector --log-level DEBUG
```

You will then see: `[sensor_device_05] alert suppressed (cooldown 60s)` every time a second confirmation is blocked.
