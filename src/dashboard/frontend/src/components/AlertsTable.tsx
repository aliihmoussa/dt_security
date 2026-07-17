import { useEffect, useRef, useState } from "react";
import { Alert } from "../types";
import socket from "../socket";

const ATTACK_COLORS: Record<string, string> = {
  ddos:       "text-red-400 bg-red-900/40",
  dos:        "text-red-400 bg-red-900/40",
  malware:    "text-red-500 bg-red-900/40",
  mitm:       "text-purple-400 bg-purple-900/40",
  recon:      "text-yellow-400 bg-yellow-900/20",
  bruteforce: "text-orange-400 bg-orange-900/30",
  web:        "text-orange-300 bg-orange-900/20",
  benign:     "text-emerald-400 bg-emerald-900/20",
};

const ACTION_STYLE: Record<string, { cls: string; label: string; icon: string }> = {
  blocked:    { cls: "text-red-400 bg-red-900/40",      label: "BLOCKED",      icon: "⊘" },
  quarantine: { cls: "text-purple-400 bg-purple-900/40", label: "QUARANTINE",   icon: "⬡" },
  rate_limit: { cls: "text-amber-400 bg-amber-900/30",  label: "RATE LIMIT",   icon: "⇓" },
  lock_mqtt:  { cls: "text-orange-400 bg-orange-900/30",label: "LOCK MQTT",    icon: "⊗" },
  alert_only: { cls: "text-slate-400 bg-slate-800",     label: "MONITOR",      icon: "◎" },
};

const CONFIDENCE_THRESHOLD = 0.90;

function fmt(ts: string) {
  try {
    return new Date(ts).toLocaleTimeString();
  } catch {
    return ts;
  }
}

interface Props {
  selectedAlert?: { device_id: string; time: string } | null;
  onSelectAlert?: (alert: { device_id: string; time: string } | null) => void;
}

export default function AlertsTable({ selectedAlert, onSelectAlert }: Props) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Initial load
  useEffect(() => {
    fetch("/api/alerts")
      .then((r) => r.json())
      .then((data) => setAlerts(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  // Live push via SocketIO
  useEffect(() => {
    const handler = (alert: Alert) => {
      setAlerts((prev) => {
        const next = [alert, ...prev].slice(0, 50);
        return next;
      });
    };
    socket.on("alert", handler);
    return () => { socket.off("alert", handler); };
  }, []);

  return (
    <section className="bg-slate-900 rounded-xl p-4 border border-slate-700 flex flex-col">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold text-slate-100">
          Attack Alerts
          <span className="ml-2 text-xs text-slate-500 font-normal">last 50 · click a row for its SHAP</span>
        </h2>
        {alerts.length > 0 && (
          <button
            onClick={() => { setAlerts([]); onSelectAlert?.(null); }}
            title="Clear alert list"
            className="text-slate-600 hover:text-slate-300 text-xs px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors"
          >
            ✕ Clear
          </button>
        )}
      </div>

      <div className="overflow-auto max-h-64 text-xs">
        <table className="w-full border-collapse">
          <thead className="sticky top-0 bg-slate-900 text-slate-400">
            <tr>
              <th className="text-left py-1 pr-3 font-medium">Time</th>
              <th className="text-left py-1 pr-3 font-medium">Device</th>
              <th className="text-left py-1 pr-3 font-medium">Attack</th>
              <th className="text-left py-1 pr-3 font-medium">Action</th>
              <th className="text-right py-1 pr-3 font-medium">Conf</th>
              <th className="text-right py-1 font-medium">ms</th>
            </tr>
          </thead>
          <tbody>
            {alerts.map((a, i) => {
              const aCls   = ATTACK_COLORS[a.attack_type] ?? "text-slate-300";
              const action = ACTION_STYLE[a.action] ?? {
                cls: "text-slate-400 bg-slate-800",
                label: a.action.toUpperCase().replace("_", " "),
                icon: "·",
              };
              const lowConf    = a.confidence < CONFIDENCE_THRESHOLD;
              const needsReview = a.action === "alert_only" && lowConf;
              const isSelected = selectedAlert?.device_id === a.device_id && selectedAlert?.time === a.time;
              return (
                <tr
                  key={i}
                  onClick={() => onSelectAlert?.(isSelected ? null : { device_id: a.device_id, time: a.time })}
                  className={`border-t cursor-pointer transition-colors ${
                    isSelected
                      ? "border-orange-700 bg-orange-950/30"
                      : "border-slate-800 hover:bg-slate-800/40"
                  }`}
                >
                  <td className="py-1 pr-3 text-slate-500 whitespace-nowrap">{fmt(a.time)}</td>
                  <td className="py-1 pr-3 text-slate-300 whitespace-nowrap">
                    {a.device_id.replace("sensor_device_", "dev_")}
                  </td>
                  <td className="py-1 pr-3">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${aCls}`}>
                      {a.attack_type.toUpperCase()}
                    </span>
                  </td>
                  <td className="py-1 pr-3">
                    <div className="flex items-center gap-1">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${action.cls}`}>
                        {action.icon} {action.label}
                      </span>
                      {needsReview && (
                        <span
                          title={`Confidence ${(a.confidence * 100).toFixed(1)}% < 90% — human review required`}
                          className="px-1.5 py-0.5 rounded text-[10px] font-bold text-yellow-300 bg-yellow-900/40 border border-yellow-700/50"
                        >
                          ⚠ Review
                        </span>
                      )}
                    </div>
                  </td>
                  <td className={`py-1 pr-3 text-right font-medium ${lowConf ? "text-yellow-400" : "text-slate-300"}`}>
                    {(a.confidence * 100).toFixed(1)}%
                  </td>
                  <td className="py-1 text-right text-slate-500">
                    {a.total_ms ? Math.round(a.total_ms) : "—"}
                  </td>
                </tr>
              );
            })}
            {alerts.length === 0 && (
              <tr>
                <td colSpan={6} className="py-4 text-center text-slate-600">No alerts yet</td>
              </tr>
            )}
          </tbody>
        </table>
        <div ref={bottomRef} />
      </div>
    </section>
  );
}
