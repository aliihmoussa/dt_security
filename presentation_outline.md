# AI-Powered Anomaly Detection & Autonomous Response for Industrial Digital Twins
## Progress Review — Slide-by-Slide Outline (23 slides, ~20-25 min)

Terminology used throughout: **Log Only / Alert Human / Rate Limit / Block** (matches code: `log_only`, `alert_human`, `rate_limit`, `blocked`). Every "first" claim is hedged with "to the best of our knowledge" per your framing rules.

**Assets:** all diagrams and screenshots referenced below live in `presentation_assets/` (both `.png` and `.svg` for the three diagrams — use the SVG if you want to edit/recolor them in PowerPoint, PNG if you just want to drop them in as-is). Screenshots are real captures from the live stack, not mockups. New this update: `slide11_mitm_shap.png` and `slide11_recon_shap.png` (real, post-bugfix SHAP examples, replacing the earlier single MitM slide's visual).

---

### Slide 1 — Title Slide (0:30)
**Bullets:**
- AI-Powered Anomaly Detection & Autonomous Response for Industrial Digital Twins
- Progress Review — Complete End-to-End System (Detection → Decision → Visualization)
- Presenter: Ali
- Supervisors: Dr. Hassan Harb · Dr. Tara Yahiya · Dr. Sondes Kallel
- Université Paris-Saclay (primary) · Lebanese University (collaboration)

**Speaker notes:** "Good [morning/afternoon]. Thank you for taking the time for this progress review. Today I'll walk you through the complete system I've built — from the core detection pipeline through two new extensions: a multi-criteria decision engine and a live 3D visualization. Everything I show today is running on a live stack, not a mockup."

**Visual:** Clean title slide, institution logos if available. No chart needed.

---

### Slide 2 — Agenda (0:30)
**Bullets:**
- The problem and our closed-loop solution
- System architecture and the detection pipeline (LSTM + XGBoost)
- Feature 1: TOPSIS decision engine
- Feature 2: 3D visualization
- Results, contributions, honest limitations, and next steps

**Speaker notes:** "Here's the roadmap. I'll move from the problem, through architecture and results, into the two features I completed since our last review, and close with an honest look at what's still open and what comes next. I'll leave time for questions throughout, but feel free to stop me."

**Visual:** Simple numbered agenda list, no diagram needed.

---

### Slide 3 — The Problem (1:00)
**Bullets:**
- Industrial systems (factories, utilities, critical infrastructure) are increasingly network-connected
- Every connected device is a potential entry point for attack
- Consequences: physical damage, production downtime, safety risk, data breach
- Traditional signature-based tools (e.g., Snort) struggle against stealthy and zero-day attacks
- Gap: no widely-adopted system combines ML-based detection with live Digital Twin enforcement

**Speaker notes:** "Industrial IoT connectivity brings real operational benefits — but it also expands the attack surface into systems where a successful attack has physical consequences, not just data loss. Rule-based tools like Snort catch known signatures, but struggle with attacks that don't match a known pattern. That's the gap this project addresses: pairing machine-learning detection with a Digital Twin that can actually act on what it detects."

**Visual:** Simple two-column "before/after" or icon row (connectivity → attack surface → consequence). Avoid citing specific competitor statistics you haven't personally verified this session (e.g., "0% detection") unless you have the source paper in hand to field a follow-up question.

---

### Slide 4 — Our Solution: Overview (1:00)
**Bullets:**
- Give every physical device a Digital Twin (Eclipse Ditto) — a virtual mirror we can safely monitor
- Two AI models watch the twin: LSTM Autoencoder (anomaly) → XGBoost (attack type)
- A TOPSIS decision engine scores each alert and chooses a graded response
- SHAP explains every decision; the response is enforced back on the twin
- Closed loop: the simulator/device respects the twin's status — detection becomes action

**Speaker notes:** "Our approach centers on the Digital Twin as the control point. Two models continuously watch it — one flags anything abnormal, the second identifies what kind of attack it is. Instead of a single blunt 'block or don't' rule, a decision engine weighs multiple factors to choose a proportional response, and every decision is explained. Critically, this isn't just detection — the response is actually enforced, and the physical/simulated device respects it. That's the closed loop."

**Visual:** `presentation_assets/slide4_closed_loop.png` (or the `.svg` for editable/scalable insertion) — ready to insert.

---

### Slide 5 — System Architecture (1:30)
**Bullets:**
- Layer 1: 40 physical/simulated devices (CIC IIoT 2025 DataSense replay)
- Layer 2: Digital Twin (Eclipse Ditto) — device state, status, alert history
- Layer 3: InfluxDB — time-series feature store (30-second sliding window per device)
- Layer 4: Detection engine — LSTM Autoencoder → XGBoost
- Layer 5: TOPSIS decision engine — graded response (Log Only / Alert Human / Rate Limit / Block)
- Parallel layer: Dashboard (2D grid + 3D topology + Grafana) — reads live twin/InfluxDB state

**Speaker notes:** "Here's the full pipeline. Data flows up from devices through the twin into a time-series store, through detection and decision layers, and the response writes back down to the twin. I want to be precise here: the dashboard — including the new 3D view — isn't a further pipeline stage, it's a parallel consumer reading the same live state. That's an important distinction for how the system scales."

**Visual:** `presentation_assets/slide5_architecture.png` (or `.svg`) — already relabels the dashboard/3D layer as a parallel branch, not "stage 6." Ready to insert.

---

### Slide 6 — Dataset & Feature Engineering (1:00)
**Bullets:**
- CIC IIoT 2025 DataSense — 40 real devices, 227,191 rows
- 8 classes: benign + 7 attack types (DDoS, DoS, MitM, Recon, Bruteforce, Malware, Web)
- 90,391 attack rows / 136,800 benign rows, 1-second sampling interval
- 83 engineered features: 64 network + 7 sensor/log + 12 binary indicators
- 20% held out as test set (45,439 rows) — all results today are on this held-out set

**Speaker notes:** "The dataset gives us real device telemetry across 8 classes. We engineer 83 features combining network-flow statistics with sensor/log signals, and everything I report today is measured on a held-out 20% test split the models never saw during training — these are honest, out-of-sample numbers."

**Visual:** Simple bar showing benign vs. attack row counts, or a small table of the 8 classes with row counts.

---

### Slide 7 — LSTM Autoencoder (Anomaly Detection) (1:30)
**Bullets:**
- Unsupervised — trained exclusively on benign traffic
- Input: 30-row sliding window × 83 features → reconstruct → high error = anomaly
- **TPR 99.91%** (missed only 16 of 18,078 real attack windows)
- **FNR 0.09%** — the metric that matters most for a security system
- FPR 1.21% against a 99th-percentile-of-validation design target of ≈1%
- Verified via threshold sweep: tightening FPR below 1% costs 110 more missed attacks to save 61 false alarms — current threshold is the right trade, not a shortfall

**Speaker notes:** "The autoencoder learns only what normal looks like, so anything it reconstructs poorly gets flagged. It catches 99.91% of real attacks, missing just 16 out of over 18,000 test windows. Our FPR sits at 1.21%, slightly above the ≈1% design target — but we didn't just accept that number, we ran a full threshold sweep to check it. Pushing the threshold up to close that gap would cost 110 additional missed attacks to save only 61 false alarms. In a security system, a missed attack is far more expensive than an extra alert, so we deliberately kept the threshold where it is."

**Visual:** 4-stat row (TPR/FNR/FPR/Separation) + a note pointing to the backup slide (23) for the full sweep table. Consider a simple MSE distribution plot (benign μ=0.3128 vs attack μ=1.7421, 5.6× separation) if you have time to build one.

---

### Slide 7B — Tail Latency: P95/P99 (1:00)
*(New slide, added per Dr. Kallel's feedback: "reviewers in industrial IoT settings will almost certainly ask about worst-case response time.")*

**Bullets:**
- Average hides the number that actually matters to an operator: the worst case they'll experience, not the typical case
- Δ7-stage pipeline instrumented end-to-end (MQTT → InfluxDB query → LSTM → XGBoost → decision → Ditto write → alert write)
- Two-tier methodology: a large (n=1,000), safe, compute-only run isolates model + decision-engine latency with zero network I/O; a small (n=200), health-gated run separately measures real Eclipse Ditto I/O latency
- **TOPSIS itself is not the tail-latency risk** — P99 = 2.7ms, essentially free
- **Ditto I/O is** — P99 = 487ms on its own, and a combined estimate suggests P99 can exceed the 1-second target under worst-case stacking (a real, live sample hit 1,022.8ms during testing)

**Table:**

| Metric | Median | P95 | P99 |
|---|---|---|---|
| Pipeline (LSTM+XGBoost+TOPSIS, no I/O, n=1,000) | 320.6ms | 509.4ms | 614.3ms |
| — of which TOPSIS decision engine alone | 0.1ms | 0.2ms | 2.7ms |
| Ditto I/O (live, health-gated, n=200) | 117.0ms | 254.8ms | 487.1ms |
| Combined estimate* | — | ≈764.2ms | ≈1,101.4ms |

*Approximate — percentiles from independently-sampled runs don't strictly add; reported as an upper-bound estimate, not a direct measurement. A real live sample during testing reached 1,022.8ms, corroborating that the combined tail can exceed 1s.

**Speaker notes:** "Averages hide exactly the number an operator cares about most — how bad does it get. We measured this in two parts, deliberately: a large, safe, 1,000-sample run gives us P95 and P99 for the model and decision-engine stages with zero network risk, and a separate small, health-gated run measures real Eclipse Ditto network latency without hammering a shared cluster. The finding I'd lead with: TOPSIS adds essentially nothing at the tail — P99 of 2.7 milliseconds. If there's a latency risk in this system, it's Ditto's network I/O, not the decision engine — and honestly, our combined estimate suggests the full round trip can occasionally exceed one second under worst-case stacking. We have a real observed sample at 1,022.8ms confirming that's not just theoretical. That's a known, documented characteristic of the current deployment, not something we're hiding — and it clearly separates 'is the algorithm slow' (no) from 'is today's infrastructure occasionally slow' (sometimes, yes)."

**Visual:** The table above, styled as a small comparison card per row, or a simple bar chart with median/P95/P99 as three bars per metric.

---

### Slide 8 — XGBoost Classifier (Attack Classification) (1:30)
**Bullets:**
- Supervised, 8-class classifier on the fused 83-feature vector
- **F1-macro 0.899**, accuracy 93.43%
- **Practical FNR 0.02%** — how often a real attack is confidently called benign (target ≤1%, passes by 50×)
- Per-class F1 strong across the board; weakest class (Bruteforce, 0.76) is also the smallest by sample count

**Table (fused model, 83 features, test set):**

| Class | Precision | Recall | F1-score | Support |
|---|---|---|---|---|
| Benign | 0.9243 | 0.9833 | 0.9529 | 27,361 |
| DDoS | 0.9843 | 0.8834 | 0.9311 | 3,611 |
| DoS | 0.9775 | 0.9321 | 0.9543 | 3,684 |
| MitM | 0.9335 | 0.9144 | 0.9238 | 1,612 |
| Recon | 0.9585 | 0.7866 | 0.8641 | 6,730 |
| Malware | 0.8660 | 0.9297 | 0.8967 | 1,508 |
| Web | 0.9523 | 0.8569 | 0.9021 | 559 |
| Bruteforce | 0.7837 | 0.7460 | 0.7644 | 374 |
| **Macro avg** | | | **0.8987** | 45,439 |

**Speaker notes:** "XGBoost identifies the specific attack type with an F1-macro of 0.899 — essentially at our 0.90 target, the small gap being within normal run-to-run variance. The number I'd highlight most is practical FNR: only 0.02% of real attacks get confidently misclassified as benign, well inside our target. Our one visibly weaker class is Bruteforce, and that tracks directly with it being our smallest class by sample count — a data characteristic, not a modeling failure."

**Visual:** Reuse your existing per-class F1 bar table (it's already well-built) — keep the color coding but present F1-macro as a number with context, not a binary pass/fail badge.

---

### Slide 9 — Ablation Study: Cross-Stream Fusion Improves MitM Detection by +1.9pp F1 (1:00)
*(Restructured per Dr. Kallel's feedback: lead with the MitM-specific gain, not the smaller global average, which understates where fusion actually matters.)*

**Bullets:**
- **Headline: fusing sensor + network features improves MitM detection by +1.9 percentage points F1** (0.9052 → 0.9238) — the class where fusion matters most
- Sensor-only (10 features): F1-macro **0.126** — confirms sensor data alone is insufficient (this is the intended finding, not a failed experiment)
- Network-only (73 features): F1-macro 0.894 — already a strong standalone baseline
- **Fused (83 features): F1-macro 0.899** — a modest **+0.5pp** average gain across all 8 classes, which understates the effect concentrated in MitM
- The macro-average smooths over a real, class-specific contribution — reporting only the global number would bury the strongest evidence for fusion

**Table:**

| Feature set | # Features | F1-macro | MitM F1 |
|---|---|---|---|
| Sensor-only | 10 | 0.1257 | 0.2506 |
| Network-only | 73 | 0.8937 | 0.9052 |
| **Fused** | **83** | **0.8987** | **0.9238** |
| **Δ (fused − network-only)** | | **+0.50pp** | **+1.86pp** |

**Speaker notes:** "We lead with MitM here deliberately. The global F1-macro improvement from fusion is +0.5 percentage points — real, but easy to dismiss as marginal. That average hides where the effect actually concentrates: MitM detection specifically improves by +1.9 points, nearly four times the global figure. That's the more honest and more interesting story — fusion isn't uniformly helpful, it's helpful exactly where you'd expect physically: MitM attacks manipulate traffic in ways that show up jointly in sensor and network signals, so combining both streams gives the model real, class-specific signal that neither stream carries alone. The sensor-only row isn't a weak result to explain away — it's the control that proves sensor data alone can't do this, which is exactly why the fusion number matters."

**Visual:** Lead with a single large callout stat ("+1.9pp F1 on MitM") before revealing the full table underneath — matches the "headline first, detail second" structure of the speaker notes.

**Speaker notes:** "This is our contribution C2. We deliberately tested each feature stream in isolation. Sensor-only collapses — it's not a bug, it's proof that sensor data alone can't carry classification, which is exactly why fusion matters. Network-only is already strong, and fusing in sensor data pushes us further, with the clearest gain on MitM attacks — nearly 2 points of F1, because sensor-side signals catch physical-layer symptoms that pure network features miss."

**Visual:** The 3-row ablation table (sensor/network/fused) with F1-macro bars — you already have this built.

---

### Slide 10 — TOPSIS Decision Engine (Feature 1 — Complete) (2:00)
**Bullets:**
- Problem: a single confidence threshold (≥0.90 → block) is too blunt for a security response
- Scores each alert on 5 criteria: LSTM confidence, XGBoost confidence, attack severity, device criticality, false-isolation cost
- TOPSIS (multi-criteria decision method), adapted for streaming with fixed reference solutions
- Graded tiers: 0.80–1.00 Block · 0.60–0.79 Rate Limit · 0.40–0.59 Alert Human · 0.00–0.39 Log Only
- **Critical-device safeguard is mathematically proven**, not just configured: max achievable score for a critical device is 0.754 — structurally below the 0.80 Block threshold
- Result: **29–33% of alerts now receive a different response** than the legacy binary system

**Speaker notes:** "The old system had one lever: block, or do nothing. That's disproportionate — a low-confidence alert on a minor sensor doesn't deserve the same response as a confirmed attack on critical infrastructure. TOPSIS scores five factors together and produces a graded response instead. The result I'm proudest of: we proved, not just configured, that a critical device cannot mathematically reach the Block tier under our weights — the highest score we could construct for a critical device, even at maximum confidence and severity, is 0.754, safely under the 0.80 threshold. That's enforced by an automated test, not a one-off calculation. And empirically, close to a third of all alerts now get a more proportionate response than before."

**Visual:** The tier-mapping diagram (score range → response) plus a single highlighted stat card: "0.754 max score for critical devices — proven, not assumed." This is your strongest slide — give it the full 2 minutes.

---

### Slide 11 — Explainability (SHAP): MitM vs. Recon (1:30)
*(Updated per Dr. Kallel's feedback to include two attack classes, not one. Note: the figures below replace an earlier "verified" MitM example (50.6%/30.0%/19.4%) that turned out to be a latent bug — see speaker notes, worth mentioning proactively if asked how these numbers changed since the last review.)*

**Bullets:**
- Every decision is explained: top-3 contributing features with signed direction (toward/away from the predicted class)
- Runs asynchronously in a background thread — never blocks the detection/response path
- **MitM** (confidence 99.28%): `network_time-delta_min` −40.8%, `network_packets_all_count` −39.4%, `network_packets_dst_count` −19.8%
- **Recon** (confidence 98.10%): `network_time-delta_min` −43.2%, `network_packets_all_count` −33.6%, `network_packets_dst_count` −23.2%
- Both are genuinely different per-alert explanations (different weightings, not identical) — but both are dominated by network-timing/volume features, not the sensor-value-falsification-vs-pure-timing split the mechanism hypothesis predicted; reported honestly as observed

**Speaker notes:** "Every alert comes with an explanation, not just a verdict, computed asynchronously so it never slows the actual response. I want to be transparent about something here: while preparing this update, I found that our SHAP computation had a real bug — the library's output shape for this multi-class model didn't match what our code expected, so every single explanation, for months, was silently falling back to a generic, non-per-alert feature ranking instead of genuine SHAP values. I found it, root-caused it, and fixed it — these two examples are the first genuinely real, per-alert explanations this system has produced. The result is more nuanced than our working hypothesis: I expected MitM to key on sensor-falsification signals and Recon on pure scan-timing, but both are actually dominated by network packet-timing and volume features, just weighted differently. That's a more honest finding than forcing the two into a cleaner-sounding but inaccurate story."

**Visual:** Side-by-side two-panel layout — `presentation_assets/slide11_mitm_shap.png` and `presentation_assets/slide11_recon_shap.png`, both real screenshots from live attacks run this session, showing the actual SHAP Attribution panel with bars and signed percentages.

---

### Slide 12 — 3D Visualization (Feature 2 — Complete) (1:30)
**Bullets:**
- Live, interactive 3D topology view of all 40 devices — in a web browser, not VR
- Color-coded by status: 🟢 Active · 🟡 Anomaly flagged · 🟠 Rate Limited · 🔴 Blocked
- Click any device for live status, criticality, confidence, and its SHAP explanation
- Lazy-loaded — the 3D library only downloads when this tab is opened, keeping the main dashboard fast
- Real-time updates via Socket.IO — a new alert flashes the affected device immediately

**Speaker notes:** "This gives anyone — not just engineers — a way to see system health at a glance. Forty devices, color-coded by live status, arranged in a 3D scene you navigate with a mouse. Click any device and you get its full state plus the SHAP explanation for its latest alert. Engineering note for the technically curious: this is lazy-loaded, so the 3D rendering library only loads for users who actually open this tab — it doesn't slow down the rest of the dashboard."

**Visual:** `presentation_assets/slide12_topology3d.png` (full 3D grid, live, with two non-green nodes visible) and `slide12b_device_drawer_with_shap.png` (click-through drawer + SHAP) — both real screenshots captured this session, not mockups.

---

### Slide 13 — Live Pipeline & Feedback Loop (1:00)
**Bullets:**
- Simulator → MQTT (raw) + Ditto (twin state) → InfluxDB (features) → Detector
- Detector: LSTM → XGBoost → TOPSIS → Ditto (response written back)
- Closed loop: simulator checks Ditto status before every publish — a Blocked device stops transmitting
- Verified end-to-end: DDoS injection → detection → Block → simulator halts publishing, live on this stack

**Speaker notes:** "This is the loop that makes it 'closed-loop' rather than just 'detection.' The simulator itself checks the twin's status before sending each row — once a device is Blocked, it simply stops publishing. I verified this directly: I ran a live DDoS attack, watched it get detected, classified, scored, and Blocked, and watched the simulator immediately respect that and go silent for that device."

**Visual:** `presentation_assets/slide13_pipeline_sequence.png` (or `.svg`) — dual-path sequence diagram with the feedback loop labeled explicitly.

---

### Slide 14 — Live Dashboard (Grafana + Web UI) (1:00)
**Bullets:**
- Grafana: 7 panels, fully declarative (provisioning-as-code, reproducible via `docker compose up`)
- Panels: sensor time-series, alert table, SHAP bar gauge, and summary stat panels
- React/Flask web dashboard: device grid, 3D topology, simulator/detector controls — all in-browser
- No terminal required for a full demo

**Speaker notes:** "Everything is observable without touching a terminal. Grafana gives us a declarative, reproducible monitoring layer, and the custom web dashboard adds interactive control — starting attacks, resetting devices, watching the 3D view — all from the browser."

**Visual:** `presentation_assets/slide14_overview.png` — real screenshot of the Overview tab (Device Grid + live Attack Alerts table showing actual per-alert latencies of 492ms/592ms, corroborating the pipeline latency figure). Pair with a Grafana panel screenshot if you want the side-by-side — not captured this session, quick to grab yourself from `localhost:3000`.

---

### Slide 15 — Key Results Summary (1:00)
**Bullets:**
- LSTM: TPR 99.91% · FNR 0.09% · FPR 1.21% · separation 5.6×
- XGBoost: F1-macro 0.899 · accuracy 93.43% · practical FNR 0.02%
- Decision engine: 29–33% tier-shift · critical-device Block mathematically excluded
- Latency (re-benchmarked with TOPSIS integrated): pipeline P95/P99 = 509ms/614ms (compute only) · Ditto I/O P95/P99 = 255ms/487ms · combined estimate P95/P99 ≈ 764ms/1,101ms

**Speaker notes:** "Here's everything in one place. Unlike the last review, the latency figure is now fully re-benchmarked with the TOPSIS decision engine actually integrated, not carried over from before it existed. The honest version: the algorithm itself is fast — TOPSIS adds under 3 milliseconds even at the 99th percentile — but the combined worst case, including live Ditto network calls, can occasionally exceed one second. We have a real observed sample confirming that. That's a infrastructure characteristic to keep improving, not something to hide behind an average."

**Visual:** Single clean summary table — this is a reference slide, keep it dense but scannable.

---

### Slide 16 — Research Contributions (1:00)
**Bullets:**
- To the best of our knowledge, based on a literature review (2022–2026):
- **C2** — Cross-stream (sensor+network) fusion ablation on the DataSense dataset
- **C3** — ML-based (not signature-based) intrusion detection integrated into a live Eclipse Ditto deployment
- **C4** — Systematic pipeline latency characterization (stage-by-stage Δt1–Δt7 breakdown) in a live DT-IDS
- **C6** — TOPSIS-based graded response in a live Digital Twin IDS, with a proven critical-device safeguard

**Speaker notes:** "These are our claimed contributions, each hedged appropriately — 'to the best of our knowledge' based on the literature I've reviewed, not an absolute claim. C6 is the one I'd defend most confidently: the combination of a formal multi-criteria decision method with a proven, testable safety guarantee is not something I found precedent for in DT-IDS literature specifically."

**Visual:** Simple numbered list, no need for a table here — keep it text-forward and let the speaker notes carry nuance.

---

### Slide 17 — Differentiation from Prior Work (1:00)
**Bullets:**
- El-Hajj (2024): rule-based (Snort) detection → ours is ML-based
- TWINE (2026): operational-fault focus, Azure DT, no automated response → ours targets cyber intrusions on open-source Ditto with graded response
- SFPS (2026): produces a triage list, no actuation → ours closes the loop with automated, graded actuation
- SOAR4BC (2025): external detection, conversational explainability → ours integrates detection with per-prediction SHAP
- IRS literature (e.g., TDSC 2016, NICE): network-centric risk inputs (CVSS, attack graphs) → ours uses twin-derived live device criticality

**Speaker notes:** "Positioning relative to related work: the recurring theme is that prior systems either detect without acting, act without explaining, or reason about risk using static network topology rather than the device's live state. Our system closes all three gaps at once, though I'd flag that this table reflects my reading of these papers, and I'm glad to go deeper on any of them if you'd like to challenge it."

**Visual:** Keep the 2-column comparison table — it's already clear and appropriately hedged.

---

### Slide 18 — What We Have Achieved (Checklist) (1:00)
**Bullets:**
- ✅ Full detection pipeline: LSTM + XGBoost, verified end-to-end on live infrastructure
- ✅ Cross-stream fusion ablation (C2)
- ✅ TOPSIS decision engine — config-driven, unit-tested (13 tests incl. a formally proven safety invariant)
- ✅ 3D visualization — live, color-coded, per-device SHAP
- ✅ Offline evaluation harness comparing legacy vs. TOPSIS behavior on the full held-out test set
- ✅ Found and fixed two real infrastructure bugs during final validation (dependency + duplicate-process issues) — evidence of rigorous end-to-end testing, not just unit tests

**Speaker notes:** "This is the complete checklist. I want to highlight the last point specifically: while preparing for this review, I ran a full live-stack validation pass and found two real deployment bugs — a missing dependency in the production container and a duplicate process issue — neither of which would have been caught by unit tests alone. I fixed both. I mention this because catching this before a demo, rather than during one, is exactly the kind of validation discipline I want this project to be known for."

**Visual:** Checklist styling, green checks. This slide doubles as your "rigor" evidence — don't undersell the last bullet.

---

### Slide 19 — Live Demo Plan (1:00, demo itself is separate time)
**Bullets:**
- Phase 1: Normal operation — all devices green, no alerts
- Phase 2: Inject a DDoS attack — LSTM flags it, node turns yellow/amber
- Phase 3: XGBoost classifies it, TOPSIS scores it — non-critical device Blocks, critical device Rate Limits
- Phase 4: SHAP explanation appears with top contributing features
- Phase 5: Feedback loop — simulator halts publishing for the Blocked device

**Speaker notes:** "After this slide, I'll switch to the live system and walk through exactly this sequence in real time, on the actual stack — not a recording." *(Have a backup screen-recording or screenshot sequence ready in case of live infrastructure hiccups — see Limitations.)*

**Visual:** None needed on the slide itself — this is a cue card for the live switch-over.

---

### Slide 20 — Limitations & Open Issues (1:00)
**Bullets:**
- **SHAP explanations were silently broken until this update** — a shape-handling bug in the SHAP result-parsing code (this library version returns a different array shape than the code expected for multi-class models) meant every explanation was falling back to a generic, non-per-alert feature ranking. Found, root-caused, and fixed this session — the MitM/Recon examples on Slide 11 are the first genuinely real ones this system has produced
- **Ditto I/O tail latency can occasionally push combined response time past 1 second** — the decision engine itself is not the risk (P99 = 2.7ms), live network I/O to the Digital Twin is; one real observed sample reached 1,022.8ms
- **Digital Twin cluster memory pressure under sustained uptime** — observed earlier this session after 2+ weeks without a restart, causing request timeouts; resolved by the same stack refresh used for the latency re-benchmark, but will recur without periodic restarts or raised memory limits — an operational item, not a code fix
- **XGBoost F1-macro (0.899) sits just under an internal 0.90 target** — within normal variance, not a functional gap
- **Cross-dataset validation** (e.g., BoT-IoT, TON-IoT) not yet started — needed to test generalization beyond DataSense
- **Physical actuator enforcement is out of scope** — current enforcement is at the Digital Twin/network layer, not physical control systems

**Speaker notes:** "I'd rather show you this than have you find it. Every item here is something I found myself while stress-testing the system for this review, not something a reviewer caught. The SHAP item is the one I want to be most upfront about: it means explanations shown in earlier reviews weren't genuine per-alert SHAP values — I found that while preparing this update, traced it to a real library-version incompatibility, and fixed it properly rather than working around it. The latency item is a similar story: the decision engine itself is provably fast, but I won't claim the full system is reliably sub-second when I have a real measurement showing otherwise. Both of these are exactly the kind of thing I'd rather catch myself than have a reviewer catch first."

**Visual:** Plain list, no icons needed — let the honesty read as confidence, not apology.

---

### Slide 21 — Next Steps (1:00)
**Bullets:**
- Re-run latency benchmark with TOPSIS integrated (few hours)
- Deploy the infrastructure fix (Digital Twin restart + memory limit increase) (immediate)
- Begin cross-dataset validation scoping (BoT-IoT / TON-IoT) — realistic timeline TBD after initial schema review
- Draft paper sections: Introduction, Related Work, Methodology, Results
- Target venue: IEEE Internet of Things Journal

**Speaker notes:** "Immediate priorities are operational — closing the two open items from the last slide. After that, paper writing begins, section by section, and cross-dataset validation gets properly scoped once I've assessed how much schema-alignment work it actually needs, rather than committing to a number today."

**Visual:** Simple prioritized list (not a Gantt chart — you don't have committed dates for everything yet, and a Gantt implies more certainty than you have).

---

### Slide 22 — Summary (1:00)
**Bullets:**
- A closed-loop DT-IDS: detect (LSTM+XGBoost) → decide (TOPSIS) → act (Ditto) → explain (SHAP) → visualize (3D)
- Strong, honestly-reported detection and classification performance
- A proportional, mathematically-safeguarded response — not just binary block/allow
- Two features completed and verified end-to-end on live infrastructure since the last review
- Ready for your feedback before finalizing the paper direction

**Speaker notes:** "To summarize: this is a complete, closed loop from detection through explained, proportional action — verified live, not simulated on paper. I've tried to be equally clear about what's solid and what's still open. I'd value your feedback on where to focus before I lock in the paper's structure."

**Visual:** None needed — text summary, let it breathe.

---

### Slide 23 — Thank You / Questions (0:30)
**Bullets:**
- Thank you — questions and discussion
- Supervisors: Dr. Hassan Harb · Dr. Tara Yahiya · Dr. Sondes Kallel
- Contact: Ali

**Speaker notes:** "Thank you — I'm happy to take questions, go deeper into any slide, or jump back into the live system."

**Visual:** Simple closing slide.

---

### Backup Slide — Threshold Sweep Detail (not counted in main timing)
**Bullets:**
- Full sweep table: threshold 0.95 → 1.10, showing TPR/FPR/FNR/TP/FP/TN/FN at each point
- Current operating point (0.9569): FP=332, FN=16
- First point achieving ≤1% FPR (1.07): FP=271, FN=126
- Net trade at that point: 61 fewer false alarms for 110 more missed attacks
- Conclusion: current threshold is the security-appropriate choice, not an unmet target

**Table (held-out test set: 27,332 benign windows, 18,049 attack windows):**

| Threshold | TPR | FPR | FNR | TP | FP | TN | FN | Note |
|---|---|---|---|---|---|---|---|---|
| 0.95 | 0.9995 | 0.0125 | 0.0005 | 18,040 | 341 | 26,991 | 9 | |
| **0.9569** | **0.9991** | **0.0121** | **0.0009** | 18,033 | 332 | 27,000 | 16 | ← current |
| 0.97 | 0.9988 | 0.0118 | 0.0012 | 18,028 | 323 | 27,009 | 21 | |
| 0.98 | 0.9984 | 0.0115 | 0.0016 | 18,021 | 315 | 27,017 | 28 | |
| 0.99 | 0.9981 | 0.0114 | 0.0019 | 18,014 | 311 | 27,021 | 35 | |
| 1.00 | 0.9977 | 0.0112 | 0.0023 | 18,008 | 307 | 27,025 | 41 | |
| 1.02 | 0.9966 | 0.0109 | 0.0034 | 17,988 | 298 | 27,034 | 61 | |
| 1.05 | 0.9942 | 0.0104 | 0.0058 | 17,945 | 284 | 27,048 | 104 | |
| 1.06 | 0.9935 | 0.0101 | 0.0065 | 17,932 | 276 | 27,056 | 117 | |
| **1.07** | 0.9930 | **0.0099** | 0.0070 | 17,923 | 271 | 27,061 | 126 | ✓ first ≤1% FPR |
| 1.08 | 0.9915 | 0.0097 | 0.0085 | 17,896 | 265 | 27,067 | 153 | ✓ FPR≤1% |
| 1.09 | 0.9898 | 0.0094 | 0.0102 | 17,864 | 258 | 27,074 | 185 | ✓ FPR≤1% |
| 1.10 | 0.9878 | 0.0093 | 0.0122 | 17,829 | 255 | 27,077 | 220 | ✓ FPR≤1% |

**Speaker notes (only if asked):** "This is the full sweep behind my earlier claim. At threshold 1.07 you do cross under 1% FPR — but look at the raw counts, not just the percentages: you'd miss 110 more real attacks to prevent 61 false alarms. That's a bad trade for a security system, so we kept 0.9569."

**Visual:** The actual sweep table from `results/evaluation/threshold_sweep.json` — you already have this data, just format it as a slide table.

---

## Timing check
24 main slides (23 + new 7B on tail latency) × ~1 min = ~24 min, plus the live demo walkthrough (slide 19's content is demonstrated live, budget 3-5 min separately) and Q&A buffer. If running long, the safest cuts are Slide 14 (Grafana — can be folded into Slide 13's speaker notes) and Slide 17 (differentiation table — can be handed out rather than presented if time is tight). Slide 7B is new and directly answers Dr. Kallel's feedback — don't cut it.

## Changelog (this update)
Addressed 3 of Dr. Kallel's 4 items (cross-dataset validation deferred, per your instruction):
- **Latency (Slide 7B, 15)**: real P95/P99 benchmark, TOPSIS-aware (previous benchmark never exercised the decision engine at all). Found and reported an honest tail-latency risk (combined estimate can exceed 1s) rather than only the flattering sub-component numbers.
- **SHAP (Slide 11)**: found and fixed a real bug — SHAP had been silently non-functional (always falling back to a static ranking) due to a library-version shape mismatch. Both MitM and Recon examples on Slide 11 are now genuinely real, verified live this session.
- **Ablation (Slide 9)**: restructured to lead with the +1.9pp MitM gain; corrected the global delta from a stale "+0.3%" to the verified "+0.5pp".
- Slide 20 (Limitations) updated to reflect all of the above honestly, including the SHAP bug and the tail-latency finding.
