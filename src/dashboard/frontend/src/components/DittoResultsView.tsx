import { useMemo } from "react";

type DeviceAction = "created" | "updated" | "failed" | "pending";
interface DeviceStatus { action: DeviceAction; criticality: "standard" | "critical"; }

const ALL_DEVICES = Array.from({ length: 40 }, (_, i) =>
  `sensor_device_${String(i + 1).padStart(2, "0")}`
);
const CRITICAL_SET = new Set(["sensor_device_01", "sensor_device_02", "sensor_device_05", "sensor_device_10"]);

function msg(raw: string): string {
  const i = raw.indexOf(" - ");
  return i >= 0 ? raw.slice(i + 3).trim() : raw.trim();
}

function parseLogs(logs: string[]): Record<string, DeviceStatus> {
  const map: Record<string, DeviceStatus> = {};
  for (const raw of logs) {
    const line = msg(raw);
    // ✓ factory:sensor_device_01 (standard) — created
    const ok = line.match(/✓\s+\S+:(sensor_device_\d+)\s+\(\w+\)\s+—\s+(\w+)/);
    if (ok) {
      map[ok[1]] = {
        action: ok[2] as DeviceAction,
        criticality: CRITICAL_SET.has(ok[1]) ? "critical" : "standard",
      };
    }
    // ✗ factory:sensor_device_XX: error
    const fail = line.match(/✗\s+\S+:(sensor_device_\d+)/);
    if (fail) {
      map[fail[1]] = {
        action: "failed",
        criticality: CRITICAL_SET.has(fail[1]) ? "critical" : "standard",
      };
    }
  }
  return map;
}

const STATUS_STYLE: Record<DeviceAction, string> = {
  created: "bg-emerald-900/60 text-emerald-400 border-emerald-700",
  updated: "bg-sky-900/60     text-sky-400     border-sky-700",
  failed:  "bg-red-900/60     text-red-400     border-red-700",
  pending: "bg-slate-800      text-slate-600   border-slate-700",
};

export default function DittoResultsView({ logs }: { logs: string[] }) {
  const deviceMap = useMemo(() => parseLogs(logs), [logs]);

  if (logs.length === 0) return null;

  const done    = Object.keys(deviceMap).length;
  const created = Object.values(deviceMap).filter(v => v.action === "created").length;
  const updated = Object.values(deviceMap).filter(v => v.action === "updated").length;
  const failed  = Object.values(deviceMap).filter(v => v.action === "failed").length;
  const pct     = Math.round((done / ALL_DEVICES.length) * 100);
  const allDone = done === ALL_DEVICES.length;

  return (
    <div className="bg-slate-900 rounded-xl border border-slate-700 p-4 space-y-4">

      {/* Header + progress */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">Ditto Provisioning</h3>
          <p className="text-[10px] text-slate-500 mt-0.5">factory: namespace · 40 Things</p>
        </div>
        <span className={`text-xs font-mono font-semibold ${allDone && failed === 0 ? "text-emerald-400" : "text-slate-300"}`}>
          {done}/{ALL_DEVICES.length}
        </span>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
        <div className={`h-full rounded-full transition-all duration-500 ${failed > 0 ? "bg-red-500" : "bg-emerald-500"}`}
             style={{ width: `${pct}%` }} />
      </div>

      {/* Summary chips */}
      <div className="flex flex-wrap gap-3 text-xs">
        {created > 0 && (
          <span className="flex items-center gap-1.5 bg-emerald-950/40 border border-emerald-800/50 text-emerald-400 rounded-full px-3 py-1">
            <span className="font-bold">{created}</span> created
          </span>
        )}
        {updated > 0 && (
          <span className="flex items-center gap-1.5 bg-sky-950/40 border border-sky-800/50 text-sky-400 rounded-full px-3 py-1">
            <span className="font-bold">{updated}</span> updated
          </span>
        )}
        {failed > 0 && (
          <span className="flex items-center gap-1.5 bg-red-950/40 border border-red-800/50 text-red-400 rounded-full px-3 py-1">
            <span className="font-bold">{failed}</span> failed
          </span>
        )}
        {done === 0 && (
          <span className="text-slate-600 italic text-[11px]">Waiting for results…</span>
        )}
      </div>

      {/* 40-device grid */}
      <div className="grid grid-cols-8 gap-1.5">
        {ALL_DEVICES.map(dev => {
          const status   = deviceMap[dev];
          const action   = status?.action ?? "pending";
          const num      = dev.replace("sensor_device_", "");
          const isCrit   = CRITICAL_SET.has(dev);
          const styleCls = STATUS_STYLE[action];
          return (
            <div
              key={dev}
              title={`${dev} (${status?.criticality ?? "?"}) — ${action}`}
              className={`rounded text-center text-[10px] font-mono py-1.5 border cursor-default select-none ${styleCls} ${isCrit ? "border-2 ring-1 ring-amber-700/40" : ""}`}
            >
              {num}
            </div>
          );
        })}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-4 text-[10px] text-slate-600 border-t border-slate-800 pt-2">
        <span><span className="text-emerald-400">■</span> Created</span>
        <span><span className="text-sky-400">■</span> Updated (already existed)</span>
        <span><span className="text-red-400">■</span> Failed</span>
        <span><span className="text-slate-500">■</span> Pending / not run</span>
        <span className="ml-auto"><span className="text-amber-500">⬡</span> Critical device (double border)</span>
      </div>
    </div>
  );
}
