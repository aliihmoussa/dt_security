# IIoT Digital Twin Intrusion Detection System

A closed-loop, AI-powered intrusion detection and autonomous response system for Industrial IoT, built around a Digital Twin architecture. It detects cyberattacks on IIoT sensor networks, classifies them, scores the appropriate response with a multi-criteria decision engine, and enforces that response back onto the physical device — all without human intervention except for high-stakes cases requiring operator confirmation.

**Masters internship research** — University of Paris-Saclay · Target venue: IEEE Internet of Things Journal (IF 10.6)

---

## What it does

1. **Simulates** 40 IIoT devices (cameras, sensors, routers, actuators) by replaying real captured traffic from the CIC IIoT 2025 DataSense dataset over MQTT, mirroring each device's state into an Eclipse Ditto **Digital Twin**.
2. **Detects** anomalies in real time with an **LSTM Autoencoder** trained only on benign behavior — anything reconstructed poorly is flagged.
3. **Classifies** confirmed anomalies into one of 8 classes (`benign` + 7 attack types) with an **XGBoost** model.
4. **Scores** every confirmed attack on 5 criteria (anomaly confidence, classification confidence, attack severity, device criticality, cost of a wrong isolation) using **TOPSIS**, a multi-criteria decision method, and maps the result to a graded response — log only, alert a human, throttle, or isolate — instead of a single blunt "isolate or not" threshold.
5. **Enforces** the response against the device's Digital Twin via Ditto's REST API (rate-limit, lock, quarantine, or block), which the simulator itself respects (a blocked device stops transmitting).
6. **Explains** every decision with async SHAP attribution (top-3 contributing features), non-blocking on the detection hot path.
7. **Visualizes** everything live in a React dashboard: a 2D device grid, a 3D topology view of the whole device network, SHAP panels, Grafana time-series, and full simulator/detector control — no terminal required.

---

## Architecture

```
 40 Physical Devices (CIC IIoT 2025 DataSense replay)
          │
          │ MQTT (raw sensor data)  +  REST (Digital Twin state)
          ▼
 ┌────────────────┐      ┌──────────────┐      ┌─────────────────────┐
 │   Simulator     │ ───▶ │  Mosquitto   │ ───▶ │      Detector        │
 │ (dual-write)    │      │   (MQTT)     │      │  (MQTT-driven loop)  │
 └────────────────┘      └──────────────┘      └──────────┬───────────┘
          │                                                │
          │ scaled features                     ┌──────────┴───────────┐
          ▼                                      │ LSTM-AE  → anomaly?   │
 ┌────────────────┐                              │ XGBoost  → attack type│
 │   InfluxDB      │ ◀────────────────────────── │ TOPSIS   → tier/action│
 │ (features,      │        alerts + SHAP        │ SHAP     → why (async)│
 │  alerts, SHAP)  │                              └──────────┬───────────┘
 └────────┬───────┘                                          │
          │                                        graded response
          │                                                  ▼
          │                                      ┌─────────────────────┐
          │                                      │    Eclipse Ditto      │
          │                                      │   (Digital Twin)      │
          │                                      └──────────┬───────────┘
          │                                                  │ device state
          ▼                                                  ▼
 ┌──────────────────────────────────────────────────────────────────┐
 │      Flask + React Dashboard  ·  Grafana  ·  Device Drawer         │
 │   2D grid · 3D topology · SHAP attribution · live logs · controls  │
 └──────────────────────────────────────────────────────────────────┘
```

---

## Key features

- **Unsupervised anomaly detection** — LSTM Autoencoder trained exclusively on benign traffic; threshold frozen at the 99th percentile of benign validation MSE.
- **8-class attack classification** — XGBoost on 83 fused sensor + network features (`benign, ddos, dos, mitm, recon, bruteforce, malware, web`).
- **Multi-criteria graded response** — TOPSIS-based decision engine (`src/decision/`) replacing a single confidence threshold, with device criticality and false-isolation-cost pulling in opposite directions so critical devices are structurally harder to auto-isolate, not just gated by a hardcoded exception. Config-driven (`config/decision_config.yaml`), fully unit-tested (`tests/test_topsis.py`, `tests/test_engine.py`).
- **Digital Twin enforcement** — every response (rate-limit, lock, quarantine, block) is written to Eclipse Ditto and respected by the simulator.
- **Async, non-blocking SHAP explainability** — top-3 feature attribution per decision, with a gain-based fallback if the SHAP budget is exceeded.
- **Interactive dashboard** — Flask + Flask-SocketIO backend, React + TypeScript + Vite frontend: a 2D device grid, a live 3D topology view (Three.js / React Three Fiber) color-coded by status with click-through SHAP, an embedded Grafana view, and full simulator/detector control from the browser.
- **Offline evaluation harnesses** — reproduce detection metrics (`src/training/evaluate.py`) and compare the legacy vs. TOPSIS decision logic on the held-out test set (`src/training/evaluate_decision.py`).

---

## Tech stack

| Layer | Technology |
|---|---|
| Anomaly detection | TensorFlow / Keras (LSTM Autoencoder) |
| Classification | XGBoost |
| Decision engine | TOPSIS (custom, `src/decision/`), PyYAML-configured |
| Digital Twin | Eclipse Ditto 3.5.3 |
| Messaging | Eclipse Mosquitto (MQTT) |
| Storage | InfluxDB 2.7 (features, alerts, SHAP) |
| Explainability | SHAP (TreeExplainer + gain fallback) |
| Dashboard backend | Flask 3 + Flask-SocketIO |
| Dashboard frontend | React 18 + TypeScript + Vite + Tailwind CSS |
| 3D visualization | Three.js via `@react-three/fiber` + `@react-three/drei` |
| Monitoring | Grafana |
| Orchestration | Docker Compose |
| Testing | pytest |

---

## Verified results

| Metric | Value |
|---|---|
| Dataset | CIC IIoT 2025 DataSense — 40 physical devices, 227,191 rows |
| Engineered features | 83 (64 network + 7 sensor/log + 12 binary) |
| Attack classes | 8 (`benign` + 7 attack types) |
| LSTM-AE threshold | 0.9569 (99th percentile of benign **validation** MSE — a design target, not a test-set guarantee) |
| LSTM-AE FPR / TPR (held-out test set) | 1.21% / 99.91% (FNR 0.09%, 16 missed attacks out of 18,078). Sweep confirms the first threshold reaching ≤1% FPR (1.07) trades 61 fewer false alarms for 110 *more* missed attacks — a bad trade for a security system. See `results/evaluation/threshold_sweep.json`. |
| XGBoost F1-macro (fused model) | 0.92 |
| Pipeline latency (P95) | < 1,000 ms end-to-end |
| Decision-engine tier shift vs. legacy | ~29% (standard devices) / ~33% (critical devices) of alert actions now differ from the old binary threshold — see `results/evaluation/decision_tier_shift.json` |

---

## Project structure

```
dt_security/
├── config/
│   ├── settings.py            # all runtime constants
│   ├── decision_config.yaml   # TOPSIS weights, severity/criticality maps, tiers
│   └── docker/                # docker-compose.yml, Mosquitto, nginx, Grafana provisioning
├── data/                      # raw CSVs, processed arrays, feature schema
├── models/                    # trained LSTM-AE, XGBoost, scaler, label encoder
├── src/
│   ├── simulation/simulator.py    # dual-write CSV replay (MQTT + InfluxDB)
│   ├── detection/
│   │   ├── detector.py            # MQTT-driven core pipeline
│   │   ├── response.py            # ResponseEngine — resolves + executes decisions
│   │   ├── explainer.py           # async SHAP + gain fallback
│   │   └── model_loader.py
│   ├── decision/
│   │   ├── topsis.py              # pure TOPSIS scoring
│   │   └── engine.py              # DecisionEngine — criteria normalization + tiering
│   ├── training/
│   │   ├── train_lstm.py / train_xgboost.py
│   │   ├── evaluate.py            # reproduces detection metrics
│   │   └── evaluate_decision.py   # legacy-vs-TOPSIS tier-shift report
│   ├── dashboard/
│   │   ├── app.py, routes/, services/, repositories/   # Flask API
│   │   └── frontend/              # React + TypeScript + Vite SPA
│   │       └── src/components/Topology3D/  # 3D device topology view
│   └── monitoring/metrics.py      # pipeline latency instrumentation
├── scripts/
│   ├── setup_ditto_things.py      # provision the 40 Ditto Things
│   ├── start_dashboard.py
│   └── benchmark_latency.py
├── tests/                     # pytest suite (decision engine)
├── RUNBOOK.md                 # full setup + step-by-step run guide
├── TECHNICAL_REPORT.md        # full technical writeup for the research report
└── CLARIFICATIONS.md          # FAQ on system behavior
```

---

## Quickstart

Full details, verification steps, and troubleshooting live in **[RUNBOOK.md](RUNBOOK.md)** — this is the condensed version.

```bash
# 1. Environment
conda create -n dt-security python=3.10 -y && conda activate dt-security
pip install -r requirements.txt

# 2. Infrastructure (Ditto, Mosquitto, InfluxDB, Grafana)
cd config/docker && docker compose up -d && cd ../..

# 3. Provision the 40 Digital Twins (once)
python scripts/setup_ditto_things.py

# 4. Run the dashboard (recommended — everything from the browser)
cd src/dashboard/frontend && npm install && npm run build && cd ../../..
python scripts/start_dashboard.py
# → http://localhost:5050
```

Or run the pipeline manually across three terminals — detector, benign warmup, attack injection — see [RUNBOOK.md](RUNBOOK.md#running-the-live-detection-pipeline).

### Tests

```bash
pytest tests/ -v
```

### Reproduce evaluation metrics

```bash
python -m src.training.evaluate                 # LSTM / XGBoost metrics
python -m src.training.evaluate_decision         # legacy vs. TOPSIS tier-shift report
```

---

## Documentation

| Document | Purpose |
|---|---|
| [RUNBOOK.md](RUNBOOK.md) | Full setup, one-time provisioning, running the live pipeline, verification steps |
| [TECHNICAL_REPORT.md](TECHNICAL_REPORT.md) | Complete technical writeup — architecture, training methodology, results, future work |
| [CLARIFICATIONS.md](CLARIFICATIONS.md) | FAQ-style answers to recurring questions about system behavior |
