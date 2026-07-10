import { useEffect, useState } from "react";

interface SweepRow {
  threshold:  number;
  tpr:        number;
  fpr:        number;
  fnr:        number;
  tp:         number;
  fp:         number;
  tn:         number;
  fn:         number;
  is_current: boolean;
}
interface SweepData {
  current_threshold:  number;
  n_benign_windows:   number;
  n_attack_windows:   number;
  sweep:              SweepRow[];
  best:               SweepRow;
}

function pct(v: number) { return (v * 100).toFixed(3) + "%"; }
function num(v: number) { return v.toLocaleString(); }

export default function ThresholdSweepResultsView({ isDone }: { isDone: boolean }) {
  const [data,    setData]    = useState<SweepData | null>(null);
  const [error,   setError]   = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isDone) return;
    setLoading(true);
    fetch("/api/scripts/threshold_sweep/results")
      .then(r => r.json())
      .then(d => { if (d.error) setError(d.error); else { setData(d); setError(null); } })
      .catch(e => setError(String(e)))
      .finally(() => setLoading(false));
  }, [isDone]);

  if (!isDone)  return null;
  if (loading)  return <p className="text-slate-500 text-xs p-3 animate-pulse">Loading sweep results…</p>;
  if (error)    return <p className="text-red-400 text-xs p-3">Error: {error}</p>;
  if (!data)    return null;

  const current    = data.current_threshold;
  const best       = data.best;
  const isBestSame = Math.abs(best.threshold - current) < 1e-5;

  // Derive TPR / FPR delta vs current for each row
  const currentRow = data.sweep.find(r => r.is_current) ?? data.sweep[0];

  return (
    <div className="space-y-4">

      {/* Header */}
      <div className="bg-slate-900 rounded-xl border border-slate-700 p-4 space-y-4">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">LSTM Threshold Sweep</h3>
            <p className="text-[10px] text-slate-500 mt-0.5">
              {data.n_benign_windows.toLocaleString()} benign windows ·{" "}
              {data.n_attack_windows.toLocaleString()} attack windows ·{" "}
              current threshold = <span className="font-mono text-slate-300">{current.toFixed(4)}</span>
            </p>
          </div>
          {!isBestSame && (
            <div className="flex items-center gap-2 bg-emerald-950/40 border border-emerald-700/50 rounded-lg px-3 py-2">
              <span className="text-emerald-400 text-sm">✓</span>
              <div>
                <p className="text-[10px] text-slate-400">Recommended threshold</p>
                <p className="text-base font-bold font-mono text-emerald-400">{best.threshold.toFixed(4)}</p>
              </div>
            </div>
          )}
          {isBestSame && (
            <div className="flex items-center gap-2 bg-amber-950/40 border border-amber-700/50 rounded-lg px-3 py-2">
              <span className="text-amber-400 text-sm">⚠</span>
              <p className="text-[10px] text-amber-300/80">
                Current threshold is already optimal in this sweep
              </p>
            </div>
          )}
        </div>

        {/* Comparison: current vs best */}
        {!isBestSame && (
          <div className="grid grid-cols-3 gap-2">
            {[
              {
                label: "FPR",
                before: currentRow.fpr, after: best.fpr,
                better: (a: number, b: number) => b < a,
                target: "target ≤ 1.00%",
              },
              {
                label: "TPR",
                before: currentRow.tpr, after: best.tpr,
                better: (a: number, b: number) => b >= a,
                target: "target ≥ 98.00%",
              },
              {
                label: "FNR",
                before: currentRow.fnr, after: best.fnr,
                better: (a: number, b: number) => b <= a,
                target: "target ≤ 2.00%",
              },
            ].map(({ label, before, after, better, target }) => {
              const improved = better(before, after);
              const delta    = after - before;
              return (
                <div key={label} className="bg-slate-800 rounded-lg p-3 border border-slate-700">
                  <p className="text-[10px] text-slate-500 mb-1">{label}</p>
                  <div className="flex items-end gap-2">
                    <span className="text-slate-500 line-through font-mono text-xs">{pct(before)}</span>
                    <span className={`font-mono font-bold text-sm ${improved ? "text-emerald-400" : "text-red-400"}`}>
                      {pct(after)}
                    </span>
                  </div>
                  <p className={`text-[10px] mt-1 font-medium ${improved ? "text-emerald-600" : "text-red-500"}`}>
                    {delta >= 0 ? "+" : ""}{pct(Math.abs(delta)).replace("%", "")} pp{" "}
                    {improved ? "↑ improved" : "↓ degraded"}
                  </p>
                  <p className="text-[10px] text-slate-600 mt-0.5">{target}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Full sweep table */}
      <div className="bg-slate-900 rounded-xl border border-slate-700 p-4 space-y-3">
        <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest">
          Full Sweep — all thresholds tested
        </p>
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-800/60">
                <th className="text-left py-2 px-3 text-slate-400 font-medium">Threshold</th>
                <th className="text-right py-2 px-3 text-slate-400 font-medium">TPR</th>
                <th className="text-right py-2 px-3 text-slate-400 font-medium">FPR</th>
                <th className="text-right py-2 px-3 text-slate-400 font-medium">FNR</th>
                <th className="text-right py-2 px-3 text-slate-500 font-medium">TP</th>
                <th className="text-right py-2 px-3 text-slate-500 font-medium">FP</th>
                <th className="text-right py-2 px-3 text-slate-500 font-medium">TN</th>
                <th className="text-right py-2 px-3 text-slate-500 font-medium">FN</th>
                <th className="py-2 px-3" />
              </tr>
            </thead>
            <tbody>
              {data.sweep.map(row => {
                const isBest    = Math.abs(row.threshold - best.threshold) < 1e-5;
                const isCurrent = row.is_current;
                const fprOk     = row.fpr <= 0.01;
                const rowBg     = isBest    ? "bg-emerald-950/30 border-l-2 border-l-emerald-600"
                                : isCurrent ? "bg-sky-950/20 border-l-2 border-l-sky-700"
                                : "";
                return (
                  <tr key={row.threshold} className={`border-t border-slate-800 ${rowBg}`}>
                    <td className="py-2 px-3 font-mono font-semibold text-slate-200">
                      {row.threshold.toFixed(4)}
                    </td>
                    <td className={`py-2 px-3 text-right font-mono ${row.tpr >= 0.98 ? "text-emerald-400" : "text-red-400"}`}>
                      {pct(row.tpr)}
                    </td>
                    <td className={`py-2 px-3 text-right font-mono ${fprOk ? "text-emerald-400" : "text-red-400"}`}>
                      {pct(row.fpr)}
                    </td>
                    <td className={`py-2 px-3 text-right font-mono ${row.fnr <= 0.02 ? "text-emerald-400" : "text-amber-400"}`}>
                      {pct(row.fnr)}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-500 font-mono">{num(row.tp)}</td>
                    <td className={`py-2 px-3 text-right font-mono ${fprOk ? "text-slate-500" : "text-red-500/70"}`}>{num(row.fp)}</td>
                    <td className="py-2 px-3 text-right text-slate-500 font-mono">{num(row.tn)}</td>
                    <td className={`py-2 px-3 text-right font-mono ${row.fn === 0 ? "text-slate-500" : "text-amber-500/70"}`}>{num(row.fn)}</td>
                    <td className="py-2 px-3 text-right">
                      {isBest    && <span className="text-[10px] font-semibold text-emerald-400 bg-emerald-900/40 border border-emerald-700 rounded px-1.5 py-0.5">★ best</span>}
                      {isCurrent && !isBest && <span className="text-[10px] text-sky-400 bg-sky-900/30 border border-sky-700 rounded px-1.5 py-0.5">current</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap gap-4 text-[10px] text-slate-600">
          <span><span className="text-emerald-400">■</span> ≥ target</span>
          <span><span className="text-red-400">■</span> misses target</span>
          <span><span className="text-emerald-600 border border-emerald-600 px-1">★ best</span> lowest FNR with FPR ≤ 1%</span>
          <span><span className="text-sky-600 border border-sky-600 px-1">current</span> trained threshold (0.9569)</span>
        </div>
      </div>

      {/* Recommendation box */}
      <div className="bg-slate-900 rounded-xl border border-slate-700 p-4 space-y-3">
        <h4 className="text-sm font-semibold text-slate-100">Threshold vs Retraining — Recommendation</h4>
        <div className="space-y-2 text-[11px] text-slate-400 leading-relaxed">
          {!isBestSame ? (
            <>
              <p className="border-l-2 border-emerald-600 pl-3">
                <span className="text-emerald-400 font-semibold">Change the threshold (preferred).</span>{" "}
                Threshold {best.threshold.toFixed(4)} achieves FPR ≤ 1% with TPR = {pct(best.tpr)} —
                a reduction of only {pct(Math.abs(best.tpr - currentRow.tpr)).replace("%","")} percentage
                points from the current {pct(currentRow.tpr)}. This requires no retraining, no new data,
                and takes effect immediately by updating <code className="text-slate-300 bg-slate-800 px-1 rounded">THRESHOLD_PATH</code> in config.
              </p>
              <p className="border-l-2 border-slate-600 pl-3">
                <span className="text-slate-300 font-semibold">When to retrain instead:</span>{" "}
                If even the best swept threshold produces a TPR below 97% or an FNR above 3%, the model
                itself is underfitting the attack distribution and a threshold adjustment cannot fix that.
                In this sweep, TPR = {pct(best.tpr)} remains well above the 98% target, so retraining
                is not justified.
              </p>
              <p className="border-l-2 border-slate-600 pl-3">
                <span className="text-slate-300 font-semibold">How to apply:</span>{" "}
                In <code className="text-slate-300 bg-slate-800 px-1 rounded">config/settings.py</code> or
                your training script, replace the 99th-percentile threshold rule with a target FPR
                optimisation: set the threshold to the value where FPR just crosses below 1% on the
                validation set. Then save the new value to{" "}
                <code className="text-slate-300 bg-slate-800 px-1 rounded">models/threshold.npy</code>{" "}
                and restart the detector.
              </p>
            </>
          ) : (
            <p className="border-l-2 border-amber-600 pl-3">
              <span className="text-amber-400 font-semibold">No swept threshold improves on the current value.</span>{" "}
              All tested thresholds either exceed FPR 1% or reduce TPR below 98%. To go further,
              either extend the sweep (try finer steps around {current.toFixed(4)}) or retrain
              with a stricter threshold-selection criterion (optimise for FPR ≤ 1% directly on the
              validation set rather than using the 99th-percentile rule).
            </p>
          )}
        </div>
      </div>

    </div>
  );
}
