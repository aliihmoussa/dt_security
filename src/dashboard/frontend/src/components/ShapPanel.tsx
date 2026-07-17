import { useEffect, useState } from "react";
import { ShapEntry } from "../types";
import socket from "../socket";
import ShapBars from "./ShapBars";

const ATTACK_COLOR: Record<string, string> = {
  ddos:       "text-red-400   bg-red-900/40   border-red-700",
  dos:        "text-red-400   bg-red-900/40   border-red-700",
  malware:    "text-red-500   bg-red-950/50   border-red-800",
  mitm:       "text-purple-400 bg-purple-900/40 border-purple-700",
  recon:      "text-yellow-400 bg-yellow-900/30 border-yellow-700",
  bruteforce: "text-orange-400 bg-orange-900/30 border-orange-700",
  web:        "text-orange-300 bg-orange-950/30 border-orange-700",
  benign:     "text-emerald-400 bg-emerald-900/30 border-emerald-700",
};

function attackBadgeClass(type: string) {
  return ATTACK_COLOR[type.toLowerCase()] ?? "text-slate-300 bg-slate-800 border-slate-600";
}

function getAttackExplanation(attackType: string, topLabel: string, topPct: number): string {
  const feature = topLabel || "network traffic volume";
  const pct     = topPct > 0 ? ` (${topPct.toFixed(0)}% of model's attention)` : "";
  const t       = attackType.toLowerCase();

  if (t === "ddos")
    return `Multiple sources are flooding this device simultaneously to exhaust its network resources. ` +
      `The model focused on ${feature}${pct} — during a DDoS the packet rate spikes far above the device's ` +
      `normal baseline because thousands of spoofed or bot-driven requests arrive at once.`;

  if (t === "dos")
    return `A single source is flooding the device with traffic to exhaust its CPU or bandwidth. ` +
      `${feature}${pct} is the primary signal — unlike DDoS the traffic originates from one IP, ` +
      `but the effect on the device is the same: legitimate requests are dropped.`;

  if (t === "recon")
    return `An attacker is systematically probing this device to map open ports and discover services ` +
      `before launching a deeper attack. The model highlighted ${feature}${pct} — reconnaissance ` +
      `produces many short-lived connections to a wide range of ports, which inflates flow and IP diversity metrics.`;

  if (t === "bruteforce")
    return `Repeated automated login attempts are targeting this device, cycling through credential lists. ` +
      `${feature}${pct} is elevated — brute-force tools generate a high rate of TCP connections to ` +
      `authentication ports (SSH/Telnet/HTTP) while keeping session duration very short after each failed attempt.`;

  if (t === "mitm")
    return `Traffic interception is suspected: an attacker has inserted themselves between this device ` +
      `and the gateway to read or modify communications. ${feature}${pct} shows the ARP or routing ` +
      `manipulation that redirects traffic through the attacker's machine.`;

  if (t === "malware")
    return `The device may be infected and beaconing to a command-and-control server. ` +
      `${feature}${pct} exhibits patterns typical of malware: periodic outbound bursts at irregular ` +
      `intervals, unusual protocol mixes, and data ranges outside normal sensor operation.`;

  if (t === "web")
    return `A web application attack is in progress — likely SQL injection, path traversal, or scraping. ` +
      `${feature}${pct} is the top signal: attack tools generate a distinctive HTTP traffic pattern ` +
      `with abnormal request rates, unusual URI lengths, or rapid parameter enumeration.`;

  if (t === "benign")
    return `Model disagreement: the LSTM autoencoder flagged anomalous reconstruction error ` +
      `(MSE above threshold), but XGBoost classified the traffic as benign. ` +
      `This typically happens during the transition window when attack rows are just entering ` +
      `the 30-row sliding window alongside benign rows — the feature distribution is ambiguous. ` +
      `${feature}${pct} was the dominant feature. Monitor for a follow-up alert as more attack ` +
      `rows fill the window.`;

  return `Anomalous traffic pattern detected. The model's top contributing feature is ${feature}${pct}. ` +
    `Review the feature bars above for the full attribution breakdown.`;
}

interface Props {
  pinned?: { device_id: string; time: string } | null;
  onUnpin?: () => void;
}

export default function ShapPanel({ pinned, onUnpin }: Props) {
  const [shap, setShap]       = useState<ShapEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);
  const [cleared, setCleared] = useState(false);

  const fetchShap = async (target?: { device_id: string; time: string } | null) => {
    try {
      const url = target
        ? `/api/shap?device_id=${encodeURIComponent(target.device_id)}&at=${encodeURIComponent(target.time)}`
        : "/api/shap";
      const res = await fetch(url);
      const data = await res.json();
      if (data.error) { setError(data.error); return; }
      if (Array.isArray(data)) { setShap(data); setError(null); setCleared(false); }
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    setShap([]);
    setCleared(true);
  };

  // Pinned to a specific alert (row click in AlertsTable) — fetch that
  // alert's exact SHAP by device_id + timestamp instead of the global latest.
  useEffect(() => {
    if (!pinned) return;
    setLoading(true);
    fetchShap(pinned);
  }, [pinned?.device_id, pinned?.time]);

  // Global-latest mode — fetch on mount and after each new alert. Skipped
  // while pinned, so a new attack elsewhere doesn't yank the view away from
  // the alert the user explicitly selected.
  useEffect(() => {
    if (pinned) return;
    fetchShap();
    const handler = () => {
      setCleared(false);
      // 3 s delay: SHAP runs in a background thread and writes to InfluxDB
      // asynchronously — 1.5 s is often not enough for the write to land.
      setTimeout(() => fetchShap(), 3000);
    };
    socket.on("alert", handler);
    return () => { socket.off("alert", handler); };
  }, [pinned]);

  // Derive context from first entry (all share same attack_type / confidence)
  const ctx = shap[0];

  return (
    <section className="bg-slate-900 rounded-xl p-4 border border-slate-700 flex flex-col gap-3">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h2 className="font-semibold text-slate-100 text-sm">SHAP Attribution</h2>
          <p className="text-[10px] mt-0.5">
            {pinned ? (
              <span className="text-orange-400">
                Top-3 features · pinned: {pinned.device_id.replace("sensor_device_", "dev_")} @ {new Date(pinned.time).toLocaleTimeString()}
              </span>
            ) : (
              <span className="text-slate-500">Top-3 features · last alert</span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {ctx && (
            <>
              <span className={`text-xs font-bold uppercase px-2 py-0.5 rounded border ${attackBadgeClass(ctx.attack_type)}`}>
                {ctx.attack_type}
              </span>
              <span className="text-xs text-slate-400">
                conf <span className="text-white font-mono">{(ctx.confidence * 100).toFixed(1)}%</span>
              </span>
            </>
          )}
          {pinned && onUnpin && (
            <button
              onClick={onUnpin}
              title="Unpin — follow the latest alert again"
              className="text-orange-400 hover:text-orange-300 text-xs px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors"
            >
              ✕ Unpin
            </button>
          )}
          {!pinned && shap.length > 0 && (
            <button
              onClick={handleClear}
              title="Clear SHAP attribution"
              className="text-slate-600 hover:text-slate-300 text-xs px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors"
            >
              ✕ Clear
            </button>
          )}
        </div>
      </div>

      {/* Legend */}
      {shap.length > 0 && (
        <div className="flex gap-3 text-[10px] text-slate-500">
          <span className="flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 rounded-sm bg-emerald-500" />
            Pushes toward {ctx?.attack_type ?? "class"}
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 rounded-sm bg-red-500" />
            Pushes away
          </span>
        </div>
      )}

      {/* Loading / empty / error states */}
      {loading && <p className="text-slate-600 text-xs">Loading…</p>}
      {!loading && !error && shap.length === 0 && (
        <p className="text-slate-600 text-xs">
          {pinned
            ? "No SHAP data recorded for this alert."
            : cleared
              ? "Cleared — will repopulate on next alert."
              : "No SHAP data yet — run an attack to populate."}
        </p>
      )}
      {error && (
        <p className="text-red-400 text-xs">Error: {error}</p>
      )}

      {/* Model-disagreement notice for benign XGBoost prediction */}
      {ctx && ctx.attack_type.toLowerCase() === "benign" && shap.length > 0 && (
        <div className="flex items-start gap-2 bg-amber-950/30 border border-amber-800/50 rounded-lg px-3 py-2">
          <span className="text-amber-400 text-sm shrink-0">⚠</span>
          <p className="text-[11px] text-amber-300/80 leading-relaxed">
            LSTM anomaly + XGBoost: benign — models disagree. Likely a transition window.
          </p>
        </div>
      )}

      {/* Attack explanation */}
      {ctx && shap.length > 0 && (
        <p className="text-[11px] text-slate-400 leading-relaxed border-l-2 border-slate-700 pl-3">
          {getAttackExplanation(ctx.attack_type, shap[0].human_label, shap[0].shap_abspct)}
        </p>
      )}

      {/* Feature bars */}
      <ShapBars shap={shap} />

      {/* Footer: absolute SHAP reference */}
      {shap.length > 0 && (
        <p className="text-[10px] text-slate-700 border-t border-slate-800 pt-2 mt-1">
          Bar width = relative contribution magnitude · sign = decision direction
        </p>
      )}
    </section>
  );
}
