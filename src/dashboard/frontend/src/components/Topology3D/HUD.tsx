import { useMemo } from "react";
import { Alert } from "../../types";

const ALERT_WINDOW_MS = 5 * 60_000;

interface Props {
  deviceCount: number;
  alerts: Alert[];
  lastUpdated: number | null;
}

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col items-end">
      <span className="text-slate-500 text-[9px] uppercase tracking-wide">{label}</span>
      <span className="text-slate-100 font-mono text-sm">{value}</span>
    </div>
  );
}

export default function HUD({ deviceCount, alerts, lastUpdated }: Props) {
  const now = Date.now();

  // Recency-scoped so it reads as "activity right now," not a lifetime total.
  const recentAlertCount = useMemo(
    () => alerts.filter((a) => now - new Date(a.time).getTime() < ALERT_WINDOW_MS).length,
    [alerts, now]
  );

  // Perf metric, not a recency one — uses the full capped buffer for a
  // stable sample size rather than the same 5-minute window as the count.
  const p95Latency = useMemo(
    () => percentile(alerts.map((a) => a.total_ms), 95),
    [alerts]
  );

  return (
    <div className="absolute top-3 right-3 z-10 flex gap-5 bg-slate-900/80 backdrop-blur border border-slate-700 rounded-lg px-4 py-2.5">
      <Stat label="Devices" value={String(deviceCount)} />
      <Stat label="Alerts (5m)" value={String(recentAlertCount)} />
      <Stat label="P95 Latency" value={p95Latency != null ? `${p95Latency.toFixed(0)}ms` : "—"} />
      <Stat
        label="Updated"
        value={lastUpdated != null ? new Date(lastUpdated).toLocaleTimeString() : "—"}
      />
    </div>
  );
}
