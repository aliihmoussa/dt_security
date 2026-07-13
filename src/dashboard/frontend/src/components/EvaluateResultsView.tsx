import { useMemo } from "react";

interface LstmMetrics {
  threshold?: number; fpr?: number; tpr?: number; fnr?: number;
  mse_benign?: number; mse_attack?: number; separation?: number;
}
interface ClassRow { label: string; precision: number; recall: number; f1: number; support: number; }
interface ModelResult { name: string; f1_macro?: number; classes: ClassRow[]; practical_fnr?: number; }

const ATTACK_BADGE: Record<string, string> = {
  ddos: "text-red-400", dos: "text-red-400", malware: "text-red-400",
  mitm: "text-purple-400", recon: "text-yellow-400",
  bruteforce: "text-orange-400", web: "text-orange-300",
  benign: "text-emerald-400",
};

function msg(raw: string): string {
  const i = raw.indexOf(" - ");
  return i >= 0 ? raw.slice(i + 3).trim() : raw.trim();
}

function parseLog(logs: string[]): { lstm: LstmMetrics; models: ModelResult[] } {
  const lstm: LstmMetrics = {};
  const models: ModelResult[] = [];
  let cur: ModelResult | null = null;

  for (const raw of logs) {
    const line = msg(raw);

    // LSTM metrics
    const m = (re: RegExp) => { const x = line.match(re); return x ? parseFloat(x[1]) : undefined; };
    if (m(/FPR\s*:\s*([\d.]+)/) !== undefined) lstm.fpr        = m(/FPR\s*:\s*([\d.]+)/);
    if (m(/TPR\s*:\s*([\d.]+)/) !== undefined) lstm.tpr        = m(/TPR\s*:\s*([\d.]+)/);
    if (m(/FNR\s*:\s*([\d.]+)/) !== undefined) lstm.fnr        = m(/FNR\s*:\s*([\d.]+)/);
    if (m(/Threshold\s*:\s*([\d.]+)/) !== undefined) lstm.threshold = m(/Threshold\s*:\s*([\d.]+)/);
    if (m(/Benign MSE.*:\s*([\d.]+)/) !== undefined) lstm.mse_benign = m(/Benign MSE.*:\s*([\d.]+)/);
    if (m(/Attack MSE.*:\s*([\d.]+)/) !== undefined) lstm.mse_attack = m(/Attack MSE.*:\s*([\d.]+)/);
    if (m(/Separation\s*:\s*([\d.]+)x/) !== undefined) lstm.separation = m(/Separation\s*:\s*([\d.]+)x/);

    // Model header:  ── Fused (83) ──
    const hdr = line.match(/──\s+(.+?)\s+──/);
    if (hdr && !line.includes("LSTM Auto") && !line.includes("XGBoost evaluation") && !line.includes("Table")) {
      cur = { name: hdr[1], classes: [] };
      models.push(cur);
    }

    // F1 macro
    const f1m = line.match(/F1 macro\s*=\s*([\d.]+)/);
    if (f1m && cur) cur.f1_macro = parseFloat(f1m[1]);

    // Per-class row: "  bruteforce   0.9812  0.9834  0.9823  3200"
    const cls = line.match(/^\s*(\w[\w-]*)\s+(0\.[\d]+)\s+(0\.[\d]+)\s+(0\.[\d]+)\s+(\d+)\s*$/);
    if (cls && cur && !["macro", "weighted", "accuracy"].includes(cls[1])) {
      cur.classes.push({
        label: cls[1], precision: parseFloat(cls[2]),
        recall: parseFloat(cls[3]), f1: parseFloat(cls[4]),
        support: parseInt(cls[5]),
      });
    }

    // Practical FNR
    const pfnr = line.match(/Practical FNR.*:\s*([\d.]+)/);
    if (pfnr && cur) cur.practical_fnr = parseFloat(pfnr[1]);
  }

  return { lstm, models };
}

function StatCard({ label, value, fmt = (v: number) => v.toFixed(4), target, pass }:
  { label: string; value?: number; fmt?: (v: number) => string; target: string; pass?: boolean }) {
  return (
    <div className="bg-slate-800 rounded-lg p-3 border border-slate-700 space-y-1">
      <p className="text-[10px] text-slate-500 leading-tight">{label}</p>
      <p className={`text-xl font-bold font-mono ${pass === undefined ? "text-slate-200" : pass ? "text-emerald-400" : "text-red-400"}`}>
        {value !== undefined ? fmt(value) : "—"}
      </p>
      <p className="text-[10px] text-slate-600">{target}</p>
    </div>
  );
}

export default function EvaluateResultsView({ logs, isDone }: { logs: string[]; isDone: boolean }) {
  const { lstm, models } = useMemo(() => parseLog(logs), [logs]);

  const hasLstm   = lstm.fpr !== undefined || lstm.threshold !== undefined;
  const hasModels = models.length > 0;

  if (!isDone && !hasLstm && !hasModels) return null;

  return (
    <div className="space-y-4">

      {/* LSTM */}
      {hasLstm && (
        <div className="bg-slate-900 rounded-xl border border-slate-700 p-4 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">LSTM Autoencoder</h3>
            <p className="text-[10px] text-slate-500 mt-0.5">Gate 1 — anomaly detection (unsupervised, trained on benign only)</p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <StatCard label="False Positive Rate"  value={lstm.fpr}  target="target ≤ 1.00%"  pass={lstm.fpr !== undefined  && lstm.fpr  <= 0.01} />
            <StatCard label="True Positive Rate"   value={lstm.tpr}  target="target ≥ 98.00%" pass={lstm.tpr !== undefined  && lstm.tpr  >= 0.98} />
            <StatCard label="False Negative Rate"  value={lstm.fnr}  target="target ≤ 2.00%"  pass={lstm.fnr !== undefined  && lstm.fnr  <= 0.02} />
            <StatCard label="MSE Separation"
                      value={lstm.separation}
                      fmt={v => `${v.toFixed(1)}×`}
                      target="target > 2×"
                      pass={lstm.separation !== undefined && lstm.separation > 2} />
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            {[
              { label: "Threshold",   val: lstm.threshold,  cls: "text-slate-200" },
              { label: "Benign MSE μ", val: lstm.mse_benign, cls: "text-emerald-400" },
              { label: "Attack MSE μ", val: lstm.mse_attack, cls: "text-red-400" },
            ].map(({ label, val, cls }) => (
              <div key={label} className="bg-slate-800 rounded p-2.5 border border-slate-700">
                <p className="text-[10px] text-slate-500">{label}</p>
                <p className={`font-mono font-semibold mt-0.5 ${cls}`}>{val?.toFixed(4) ?? "—"}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* XGBoost per model */}
      {models.map(mod => (
        <div key={mod.name} className="bg-slate-900 rounded-xl border border-slate-700 p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">XGBoost — {mod.name}</h3>
              <p className="text-[10px] text-slate-500 mt-0.5">Gate 2 — 8-class attack classifier</p>
            </div>
            {mod.f1_macro !== undefined && (
              <div className="flex items-center gap-2 bg-slate-800 rounded-lg px-3 py-2 border border-slate-700">
                <span className="text-[10px] text-slate-400">F1-macro</span>
                <span className={`text-lg font-bold font-mono ${mod.f1_macro >= 0.90 ? "text-emerald-400" : mod.f1_macro >= 0.85 ? "text-amber-400" : "text-red-400"}`}>
                  {mod.f1_macro.toFixed(4)}
                </span>
                <span className={`text-[10px] font-semibold ${mod.f1_macro >= 0.90 ? "text-emerald-500" : mod.f1_macro >= 0.85 ? "text-amber-500" : "text-red-500"}`}>
                  {mod.f1_macro >= 0.90 ? "✓ PASS" : mod.f1_macro >= 0.85 ? "≈ NEAR TARGET" : "✗ FAIL"}
                </span>
              </div>
            )}
          </div>

          {mod.classes.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-800/60">
                    <th className="text-left py-2 px-3 text-slate-400 font-medium">Class</th>
                    <th className="text-right py-2 px-3 text-slate-400 font-medium">Precision</th>
                    <th className="text-right py-2 px-3 text-slate-400 font-medium">Recall</th>
                    <th className="text-right py-2 px-3 text-slate-400 font-medium">F1-score</th>
                    <th className="text-right py-2 px-3 text-slate-500 font-medium">Support</th>
                    <th className="w-28 py-2 px-3 text-slate-500 font-medium">F1 bar</th>
                  </tr>
                </thead>
                <tbody>
                  {mod.classes.map(c => {
                    const f1Color = c.f1 >= 0.95 ? "text-emerald-400"
                                  : c.f1 >= 0.90 ? "text-sky-400"
                                  : c.f1 >= 0.80 ? "text-amber-400"
                                  : "text-red-400";
                    const barColor = c.f1 >= 0.95 ? "bg-emerald-500"
                                   : c.f1 >= 0.90 ? "bg-sky-500"
                                   : c.f1 >= 0.80 ? "bg-amber-500"
                                   : "bg-red-500";
                    return (
                      <tr key={c.label} className="border-t border-slate-800 hover:bg-slate-800/20">
                        <td className="py-2 px-3">
                          <span className={`font-bold uppercase text-[10px] ${ATTACK_BADGE[c.label] ?? "text-slate-300"}`}>
                            {c.label}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-slate-300">{c.precision.toFixed(4)}</td>
                        <td className="py-2 px-3 text-right font-mono text-slate-300">{c.recall.toFixed(4)}</td>
                        <td className={`py-2 px-3 text-right font-mono font-semibold ${f1Color}`}>{c.f1.toFixed(4)}</td>
                        <td className="py-2 px-3 text-right text-slate-600">{c.support.toLocaleString()}</td>
                        <td className="py-2 px-3">
                          <div className="h-1.5 bg-slate-700 rounded-full overflow-hidden">
                            <div className={`h-full ${barColor} rounded-full`}
                                 style={{ width: `${c.f1 * 100}%` }} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {mod.practical_fnr !== undefined && (
            <div className="flex items-center gap-3 bg-slate-800 rounded-lg px-3 py-2 border border-slate-700 text-xs">
              <span className="text-slate-400">Practical FNR (high-conf false benign):</span>
              <span className={`font-mono font-semibold ${mod.practical_fnr <= 0.01 ? "text-emerald-400" : "text-red-400"}`}>
                {mod.practical_fnr.toFixed(4)}
              </span>
              <span className="text-slate-600">target ≤ 0.0100</span>
              <span className={`ml-auto font-semibold text-[10px] ${mod.practical_fnr <= 0.01 ? "text-emerald-500" : "text-red-500"}`}>
                {mod.practical_fnr <= 0.01 ? "✓ PASS" : "✗ FAIL"}
              </span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
