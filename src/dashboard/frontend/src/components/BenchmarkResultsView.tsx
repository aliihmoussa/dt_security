import { useEffect, useState } from "react";

interface Stats { n: number; min: number; median: number; p95: number; max: number; }
interface BenchmarkData {
  timestamp: string;
  n_samples: number;
  window_sizes: number[];
  results: Record<string, Record<string, Stats>>;
}

const STAGES = [
  { key: "delta_t2_ms", label: "InfluxDB query",   tag: "Δt2" },
  { key: "delta_t3_ms", label: "LSTM inference",   tag: "Δt3" },
  { key: "delta_t4_ms", label: "XGBoost classify", tag: "Δt4" },
  { key: "delta_t5_ms", label: "Ditto REST call",  tag: "Δt5" },
  { key: "total_ms",    label: "Total (t0 → t5)",  tag: "target <1000ms" },
];

function msColor(ms: number) {
  if (ms <  50)  return "text-emerald-400";
  if (ms < 200)  return "text-sky-400";
  if (ms < 500)  return "text-amber-400";
  return "text-red-400";
}
function msBg(ms: number) {
  if (ms <  50)  return "bg-emerald-950/50";
  if (ms < 200)  return "bg-sky-950/50";
  if (ms < 500)  return "bg-amber-950/50";
  return "bg-red-950/50";
}

export default function BenchmarkResultsView({ isDone }: { isDone: boolean }) {
  const [data, setData]     = useState<BenchmarkData | null>(null);
  const [error, setError]   = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isDone) return;
    setLoading(true);
    fetch("/api/scripts/benchmark/results")
      .then(r => r.json())
      .then(d => { if (d.error) setError(d.error); else { setData(d); setError(null); } })
      .catch(e => setError(String(e)))
      .finally(() => setLoading(false));
  }, [isDone]);

  if (!isDone)  return null;
  if (loading)  return <p className="text-slate-500 text-xs p-3 animate-pulse">Loading results…</p>;
  if (error)    return <p className="text-red-400 text-xs p-3">Could not load results: {error}</p>;
  if (!data)    return null;

  const wKeys = data.window_sizes.map(w => `${w}s`);

  return (
    <div className="bg-slate-900 rounded-xl border border-slate-700 p-4 space-y-5">

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">Latency Benchmark Results</h3>
          <p className="text-[10px] text-slate-500 mt-0.5">
            {data.n_samples.toLocaleString()} samples · windows: {wKeys.join(", ")}
          </p>
        </div>
        <span className="text-[10px] text-slate-600 whitespace-nowrap">
          {new Date(data.timestamp).toLocaleString()}
        </span>
      </div>

      {/* P95 total cards — one per window */}
      <div>
        <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest mb-2">
          P95 End-to-End Latency · paper target &lt; 1 000 ms
        </p>
        <div className={`grid gap-2 grid-cols-${Math.min(wKeys.length, 4)}`}
             style={{ gridTemplateColumns: `repeat(${Math.min(wKeys.length, 4)}, minmax(0,1fr))` }}>
          {wKeys.map(ws => {
            const p95  = data.results[ws]?.total_ms?.p95;
            const pass = p95 !== undefined && p95 < 1000;
            return (
              <div key={ws}
                   className={`rounded-lg p-3 border ${pass ? "border-emerald-800/50 bg-emerald-950/20" : "border-red-800/50 bg-red-950/20"}`}>
                <p className="text-[10px] text-slate-400 mb-1">Window {ws}</p>
                <p className={`text-2xl font-bold font-mono ${p95 !== undefined ? msColor(p95) : "text-slate-600"}`}>
                  {p95 !== undefined ? p95.toFixed(1) : "—"}
                  <span className="text-xs text-slate-500 font-normal ml-1">ms</span>
                </p>
                <p className={`text-[10px] mt-1 font-medium ${pass ? "text-emerald-500" : "text-red-500"}`}>
                  {pass ? "✓ PASS" : p95 !== undefined ? "✗ FAIL" : "—"}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Full breakdown table */}
      <div>
        <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest mb-2">
          Table 3 — Per-Stage Breakdown (P95 ms)
        </p>
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-800/60">
                <th className="text-left py-2 px-3 text-slate-400 font-medium">Pipeline stage</th>
                {wKeys.map(ws => (
                  <th key={ws} className="text-right py-2 px-3 text-slate-400 font-medium">{ws}</th>
                ))}
                <th className="text-right py-2 px-3 text-slate-600 font-medium">median (1s)</th>
              </tr>
            </thead>
            <tbody>
              {STAGES.map(({ key, label, tag }) => {
                const isTotal = key === "total_ms";
                return (
                  <tr key={key}
                      className={`border-t border-slate-800 ${isTotal ? "bg-slate-800/30 font-semibold" : "hover:bg-slate-800/20"}`}>
                    <td className="py-2 px-3">
                      <span className={isTotal ? "text-slate-100" : "text-slate-300"}>{label}</span>
                      <span className="ml-2 text-[10px] text-slate-600">{tag}</span>
                    </td>
                    {wKeys.map(ws => {
                      const v = data.results[ws]?.[key]?.p95;
                      return (
                        <td key={ws} className="py-2 px-3 text-right">
                          <span className={`font-mono px-1.5 py-0.5 rounded text-xs ${v !== undefined ? `${msColor(v)} ${msBg(v)}` : "text-slate-600"}`}>
                            {v !== undefined ? v.toFixed(1) : "—"}
                          </span>
                        </td>
                      );
                    })}
                    <td className="py-2 px-3 text-right font-mono text-slate-600 text-xs">
                      {data.results[wKeys[0]]?.[key]?.median?.toFixed(1) ?? "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex items-center gap-4 mt-2 text-[10px] text-slate-600">
          <span><span className="text-emerald-400">■</span> &lt;50 ms</span>
          <span><span className="text-sky-400">■</span> &lt;200 ms</span>
          <span><span className="text-amber-400">■</span> &lt;500 ms</span>
          <span><span className="text-red-400">■</span> ≥500 ms</span>
        </div>
      </div>
    </div>
  );
}
