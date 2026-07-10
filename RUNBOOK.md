# IIoT Digital Twin IDS — Runbook

**Project:** Closed-loop AI-powered IDS for Industrial Digital Twins  
**Dataset:** CIC IIoT 2025 DataSense (40 Raspberry Pi devices, 227k rows, 83 features)  
**Target:** IEEE IoT Journal (IF 10.6)  
**Stack:** LSTM Autoencoder + XGBoost · Eclipse Ditto · InfluxDB · Grafana · Mosquitto

---

## Prerequisites

| Requirement | Version | Notes |
|---|---|---|
| Anaconda / Miniconda | any | conda env `dt-security` (Python 3.10) |
| Docker + Docker Compose | 28+ | infrastructure only |
| Free RAM | ≥ 8 GB | Ditto cluster is memory-heavy |
| Disk | ≥ 5 GB free | model artifacts + CSVs |

---

## Directory Layout

```
dt_security/
├── config/
│   ├── settings.py              ← all constants, import from here
│   └── docker/
│       ├── docker-compose.yml
│       ├── mosquitto.conf
│       ├── nginx.conf
│       ├── nginx.htpasswd        ← ditto:ditto (bcrypt)
│       └── grafana/
│           ├── provisioning/
│           │   ├── datasources/influxdb.yml
│           │   └── dashboards/iiot-ids.yml
│           └── dashboards/iiot-ids.json
├── data/
│   ├── raw/
│   │   ├── attack_samples_1sec.csv    (724 MB, 90 391 rows × 94 cols)
│   │   └── benign_samples_1sec.csv    (94 MB, 136 800 rows × 94 cols)
│   ├── processed/
│   │   ├── X_train.npy   (188 021, 83)
│   │   ├── X_test.npy    (45 439, 83)
│   │   ├── y_mc_train.npy / y_mc_test.npy   ← 8-class labels
│   │   └── y_bin_train.npy / y_bin_test.npy ← binary labels
│   └── feature_audit.json       ← 83 feature names, ordered
├── models/
│   ├── lstm_ae_best.h5          ← Keras 3 format, loaded via model_loader.py
│   ├── threshold.npy            ← 0.9569 (99th pct of benign val MSE)
│   ├── xgb_fused.pkl            ← 83 features, F1-macro 0.92
│   ├── xgb_sensor_only.pkl      ← ablation: 10 sensor features
│   ├── xgb_network_only.pkl     ← ablation: 73 network features
│   ├── scaler.pkl               ← StandardScaler fit on train
│   └── label_encoder.pkl        ← 8 classes: benign + 7 attacks
├── src/
│   ├── preprocessing/
│   │   ├── features.py          ← engineer_all(): 12 binary features
│   │   └── pipeline.py          ← full preprocessing → saves processed/
│   ├── training/
│   │   ├── train_lstm.py
│   │   ├── train_xgboost.py     ← trains fused + sensor + network models
│   │   └── evaluate.py          ← reproduces Table 1 / Table 2 numbers
│   ├── detection/
│   │   ├── model_loader.py      ← Keras 3→2 weight extraction (critical)
│   │   ├── detector.py          ← MQTT-driven core pipeline
│   │   ├── response.py          ← graduated response matrix
│   │   └── explainer.py         ← async SHAP + gain fallback
│   ├── simulation/
│   │   └── simulator.py         ← dual-write DataSense CSV replay
│   └── monitoring/
│       └── metrics.py           ← PipelineSpan (Δt1–Δt7)
├── scripts/
│   ├── setup_ditto_things.py    ← create 40 Eclipse Ditto Things
│   └── benchmark_latency.py     ← P95 latency table (Table 3 in paper)
├── logs/                        ← runtime logs
├── results/                     ← evaluation outputs
├── .env                         ← service credentials (loaded by settings.py)
├── requirements.txt
└── RUNBOOK.md                   ← this file
```

---

## One-Time Setup

### 1. Create conda environment

```bash
conda create -n dt-security python=3.10 -y
conda activate dt-security
cd ~/Documents/dt_security
pip install -r requirements.txt
```

Verify:
```bash
python -c "import tensorflow, xgboost, shap, paho.mqtt.client, influxdb_client; print('ALL OK')"
# Expected: ALL OK
```

### 2. Start the Docker stack

```bash
cd ~/Documents/dt_security/config/docker
docker compose up -d
```

Wait ~60 s for the Pekko cluster to form, then verify:
```bash
# Ditto API
curl -s -u ditto:ditto http://localhost:8080/api/2/things | python3 -m json.tool

# InfluxDB
curl -s http://localhost:8086/health | python3 -m json.tool

# Grafana
curl -s -u admin:admin http://localhost:3000/api/health
```

All should return `"status": "ok"` / `"database": "ok"`.

### 3. Create the 40 Ditto Things (run once)

```bash
conda activate dt-security
cd ~/Documents/dt_security
python scripts/setup_ditto_things.py
# Expected: Done: 40/40 Things created/updated.
```

Verify:
```bash
curl -s -u ditto:ditto "http://localhost:8080/api/2/things?limit=200&option=size(200)" \
  | python3 -c "import sys,json; print('Things:', len(json.load(sys.stdin)))"
# Expected: Things: 40
```

---

## Running the Live Detection Pipeline

Open three terminals, all with `conda activate dt-security` and `cd ~/Documents/dt_security`.

### Terminal 1 — Start the detector

```bash
python -m src.detection.detector --log-level INFO
```

Wait for:
```
SUCCESS | Loaded models. threshold=0.9569  features=83  Waiting for messages.
```

### Terminal 2 — Benign warmup

Fills the 30-row InfluxDB sliding window buffer (~15 s at 0.3 s/row):

```bash
python -m src.simulation.simulator benign --rows 50 --speed 0.3 --device sensor_device_03
```

Wait for: `Simulation complete: published=50 skipped=0`

### Terminal 3 — Inject DDoS attack

```bash
python -m src.simulation.simulator attack --attack-type ddos --rows 60 --speed 0.5 --device sensor_device_03
```

### Expected output in Terminal 1

Within a few seconds of the first DDoS rows arriving:

```
WARNING | ANOMALY CONFIRMED [sensor_device_03] attack=ddos  conf=0.999  mse=3.13
INFO    | [sensor_device_03] ddos conf=0.999 criticality=standard → action=blocked
```

In Terminal 3 shortly after:
```
INFO | [sensor_device_03] status=blocked — skipping publish
```

### Verify isolation in Ditto

```bash
curl -s -u ditto:ditto \
  http://localhost:8080/api/2/things/factory:sensor_device_03/features/network/properties
```

Expected:
```json
{"status": "blocked", "attack_type": "ddos", "confidence": 0.9988, ...}
```

### Verify in Grafana

Open in browser:
```
http://localhost:3000/d/iiot-ids/iiot-digital-twin-ids
```
Login: **admin / admin**

If panels appear empty, expand the time range (top-right picker) to **Last 30 minutes**.  
The dashboard auto-refreshes every **1 second** — no manual reload needed during a live demo.

| Panel | What you should see |
|---|---|
| Sensor time series | `log_data-ranges_std_deviation` per device, spikes during attack |
| Attack Alerts | Table row: `attack_type=ddos`, `action=blocked`, `confidence≈0.999` |
| SHAP Attribution | Bar chart: `network_packets_all_count`, `network_tcp-flags_std_deviation`, `network_packets_dst_count` |

---

## Response Matrix

| Attack type | Standard device | Critical device |
|---|---|---|
| recon | rate_limit | rate_limit |
| bruteforce | lock_mqtt | lock_mqtt |
| dos / ddos | **blocked** | rate_limit + human alert |
| mitm | quarantine | quarantine |
| malware | **blocked** | **blocked** |
| web | rate_limit | rate_limit |
| confidence < 0.90 | alert_only | alert_only |

**Critical devices:** `sensor_device_01`, `sensor_device_02`, `sensor_device_05`, `sensor_device_10`

---

## Resetting a Device

After a detection test, reset the device status before the next run:

```bash
DEVICE=sensor_device_03

curl -s -X PATCH -u ditto:ditto \
  -H "Content-Type: application/merge-patch+json" \
  "http://localhost:8080/api/2/things/factory:${DEVICE}/features/network/properties" \
  -d '{"status":"active","attack_type":null,"confidence":null}'
```

---

## Supervisor Demo Script (screen recording)

Recommended layout: 3 terminals side by side + browser on Grafana.

### Before you start
```bash
# 1. Ensure Docker stack is up
docker ps --format "table {{.Names}}\t{{.Status}}"

# 2. Reset target device to active
curl -s -X PATCH -u ditto:ditto \
  -H "Content-Type: application/merge-patch+json" \
  "http://localhost:8080/api/2/things/factory:sensor_device_03/features/network/properties" \
  -d '{"status":"active","attack_type":null,"confidence":null}'

# 3. Open Grafana in browser — set time range to "Last 5 minutes"
#    http://localhost:3000/d/iiot-ids/iiot-digital-twin-ids
```

### Terminal 1 — Start detector
```bash
conda activate dt-security && cd ~/Documents/dt_security
python -m src.detection.detector --log-level INFO
```
Wait for: `Loaded models. threshold=0.9569  features=83  Waiting for messages.`

### Terminal 2 — Benign warmup (~15 s)
```bash
conda activate dt-security && cd ~/Documents/dt_security
python -m src.simulation.simulator benign --rows 50 --speed 0.3 --device sensor_device_03
```
You will see: Grafana sensor panel shows a flat line. No alerts yet.

### Terminal 3 — Inject DDoS (start screen recording here)
```bash
conda activate dt-security && cd ~/Documents/dt_security
python -m src.simulation.simulator attack --attack-type ddos --rows 60 --speed 0.5 --device sensor_device_03
```

### What to narrate during the demo

| Time | Terminal 1 | Terminal 3 | Grafana |
|------|-----------|-----------|---------|
| +0 s | DDoS rows arriving, MSE climbing | "Published 5 rows…" | New colour in sensor panel |
| +5 s | `ANOMALY CONFIRMED attack=ddos conf=0.999` | continues | Alert Alerts table: new row appears (red BLOCKED) |
| +6 s | `action=blocked` | `status=blocked — skipping publish` | Decision ms, SHAP panel fills |
| +10 s | Repeated detections | All rows skipped | SHAP shows `network_packets_all_count` as #1 |

### Verify isolation live during demo
```bash
# Terminal 4 (optional) — watch device status
watch -n 2 "curl -s -u ditto:ditto \
  http://localhost:8080/api/2/things/factory:sensor_device_03/features/network/properties \
  | python3 -m json.tool"
```
The moment detection fires, `status` changes from `"active"` → `"blocked"`.

---

## Other Attack Types

```bash
# Reconnaissance
python -m src.simulation.simulator attack --attack-type recon --rows 60 --speed 0.5 --device sensor_device_07

# MitM
python -m src.simulation.simulator attack --attack-type mitm --rows 60 --speed 0.5 --device sensor_device_08

# Malware on a critical device (note: blocked even on critical)
python -m src.simulation.simulator attack --attack-type malware --rows 60 --speed 0.5 --device sensor_device_01
```

Available attack types: `ddos`, `dos`, `recon`, `bruteforce`, `mitm`, `malware`, `web`

---

## Offline Model Evaluation (paper numbers)

Reproduces Table 1 (LSTM) and Table 2 (XGBoost ablation):

```bash
conda activate dt-security
cd ~/Documents/dt_security
python -m src.training.evaluate
```

Expected metrics:
- LSTM: FPR ≤ 0.01, TPR ≥ 0.98, threshold = 0.9569
- XGBoost fused (83 feat): F1-macro ≥ 0.92
- XGBoost sensor-only (10 feat): lower (ablation baseline)
- XGBoost network-only (73 feat): ablation baseline

---

## Latency Benchmark (Table 3 in paper)

```bash
conda activate dt-security
cd ~/Documents/dt_security
python scripts/benchmark_latency.py
```

Runs 10 000 samples × 4 window sizes (1s, 3s, 5s, 10s).  
Target: **P95 < 1000 ms** total pipeline.

---

## Retraining from Scratch

Only needed if you want to retrain on updated data. The pre-trained models in `models/` are production-ready.

```bash
conda activate dt-security
cd ~/Documents/dt_security

# 1. Preprocess raw CSVs
python -m src.preprocessing.pipeline
# Output: data/processed/*.npy, data/feature_audit.json, models/scaler.pkl

# 2. Train LSTM autoencoder
python -m src.training.train_lstm
# Output: models/lstm_ae_best.h5, models/threshold.npy

# 3. Train XGBoost (fused + ablation)
python -m src.training.train_xgboost
# Output: models/xgb_fused.pkl, xgb_sensor_only.pkl, xgb_network_only.pkl, label_encoder.pkl

# 4. Evaluate
python -m src.training.evaluate
```

---

## Docker Stack Management

```bash
cd ~/Documents/dt_security/config/docker

# Start
docker compose up -d

# Stop (preserves volumes)
docker compose down

# Stop + wipe all data (InfluxDB, MongoDB, Grafana)
docker compose down -v

# Check logs for a specific service
docker compose logs -f gateway
docker compose logs -f things

# Check cluster health
docker ps --format "table {{.Names}}\t{{.Status}}"
```

Service ports:

| Service | Port | Credentials |
|---|---|---|
| Ditto API (nginx) | 8080 | ditto / ditto |
| Mosquitto MQTT | 1883 | anonymous |
| InfluxDB | 8086 | token: `mytoken123` |
| Grafana | 3000 | admin / admin |

---

## Interactive Dashboard (Phase 5)

Replaces the three-terminal workflow with a single browser UI.

**Stack:** Flask 3.0.3 + Flask-SocketIO (backend) · React 18 + TypeScript + Vite + Tailwind CSS (frontend)

### One-time frontend build

```bash
cd ~/Documents/dt_security/src/dashboard/frontend
npm install          # already done; only needed on fresh checkout
npm run build        # generates dist/ (served by Flask)
```

### Start the dashboard

```bash
conda activate dt-security
cd ~/Documents/dt_security
python scripts/start_dashboard.py
# → http://localhost:5050
```

### What you see

| Panel | Description |
|---|---|
| **Device Grid** | 40 device cards, colour-coded by status (green=active, red=blocked, amber=rate-limited). Polls Ditto every 2 s. **Reset** button on each impaired card. |
| **Simulator** | Dropdowns for mode, attack type, device, rows, speed. **Run Simulator** streams stdout to the Simulator log panel live. |
| **Detector** | Start/Stop button. **Start Detector** spawns the detector process and streams its logs live. |
| **Attack Alerts** | Live table: device, attack type (colour-coded), action, confidence, decision latency. Powered by InfluxDB + SocketIO push. |
| **Detector log** | Scrolling terminal: coloured by WARNING/INFO/ERROR/SUCCESS level. |
| **Simulator log** | Scrolling terminal: simulator stdout. |
| **SHAP Attribution** | Top-3 contributing features for the last alert, as horizontal bar chart. Refreshes after each new alert. |

### Supervisor demo in one window

1. Open `http://localhost:5050`
2. Click **Start Detector** → wait for "Loaded models. Waiting for messages."
3. Set mode=Benign, rows=50, device=sensor_device_03 → **Run Simulator** (warmup)
4. Set mode=Attack, attack_type=DDoS → **Run Simulator**
5. Watch sensor_device_03 card flip red BLOCKED, alerts table populate, SHAP fill.
6. Click **Reset** on the card to return it to active.

---

## Known Issues & Fixes Applied

| Issue | Fix |
|---|---|
| `WritePrecision.NANOSECONDS` AttributeError | Changed to `WritePrecision.NS` (influxdb-client 1.43.0) |
| SHAP write `missing 1 required argument: 'bucket'` | Added `bucket=INFLUX_BUCKET, org=INFLUX_ORG` to `write_api.write()` in explainer.py |
| Keras 3 model incompatible with TF 2.15 (Keras 2) | `model_loader.py` rebuilds architecture and extracts weights via h5py, bypassing config deserialization |
| Pekko cluster services bind to Docker IP | Added `-Dpekko.remote.artery.canonical.hostname=<service-name>` per service in JAVA_TOOL_OPTIONS |
| Ditto gateway 401 | `ENABLE_PRE_AUTHENTICATION: "true"` + `DEVOPS_SECURED: "false"` + nginx basic auth forwarding `X-Ditto-Pre-Authenticated` header |
| LSTM high FPR on benign warmup data | Expected behavior: LSTM over-catches (stage 1), XGBoost filters to "benign → alert_only" (stage 2). No destructive action taken. |

---

## Architecture Summary

```
CSV replay (simulator.py)
   │
   ├─ Path A: raw sensor values → MQTT → Mosquitto → Ditto Thing (sensors feature)
   └─ Path B: 83 scaled features → InfluxDB (measurement: iiot_features)
                                          │
                              detector.py on each MQTT message:
                                ┌─────────────────────────────┐
                                │ 1. query last 30 rows/device │
                                │ 2. LSTM MSE > 0.9569?        │
                                │    no  → benign, continue    │
                                │    yes → consecutive += 1    │
                                │ 3. consecutive ≥ 2?          │
                                │    no  → wait                │
                                │    yes → ANOMALY CONFIRMED   │
                                │ 4. XGBoost → attack_type     │
                                │ 5. response.py → Ditto PUT   │
                                │ 6. write alert to InfluxDB   │
                                │ 7. SHAP async (100ms budget) │
                                └─────────────────────────────┘
                                          │
                              Grafana (localhost:3000) ← reads InfluxDB
```
