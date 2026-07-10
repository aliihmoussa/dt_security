import { useEffect, useRef, useState } from "react";
import socket from "../socket";
import BenchmarkResultsView      from "./BenchmarkResultsView";
import EvaluateResultsView       from "./EvaluateResultsView";
import DittoResultsView          from "./DittoResultsView";
import ThresholdSweepResultsView from "./ThresholdSweepResultsView";

interface ParamOption {
  value: string;
  label: string;
}

interface ParamDef {
  key: string;
  arg: string;
  label: string;
  default: string;
  type: "number" | "text" | "select";
  options?: ParamOption[];
  hint?: string;
  multi?: boolean;
}

interface ScriptMeta {
  key: string;
  name: string;
  description: string;
  duration: string;
  produces: string[];
  params: ParamDef[];
  running: boolean;
}

function lineColor(line: string): string {
  if (/error|failed|exception|traceback/i.test(line)) return "text-red-400";
  if (/warn/i.test(line)) return "text-amber-400";
  if (/✓|success|done|saved|completed/i.test(line)) return "text-emerald-400";
  if (/p95|p99|table 3|f1[- ]macro|fpr|tpr|fnr|macro avg|weighted avg/i.test(line))
    return "text-sky-300 font-semibold";
  if (/precision\s+recall|f1-score\s+support/i.test(line))
    return "text-slate-400 font-semibold";
  if (/^─+$|^=+$|^-{3,}/.test(line.trim())) return "text-slate-600";
  if (/^\[.*\] (finished|started|stopped)/i.test(line)) return "text-slate-500 italic";
  return "text-slate-300";
}

export default function ScriptsPanel() {
  const [scripts, setScripts]         = useState<ScriptMeta[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [paramVals, setParamVals]     = useState<Record<string, string>>({});
  const [logs, setLogs]               = useState<string[]>([]);
  const [fetchError, setFetchError]   = useState<string | null>(null);
  const [autoScroll, setAutoScroll]   = useState(true);
  const [doneKeys, setDoneKeys]       = useState<Set<string>>(new Set());
  const bottomRef  = useRef<HTMLDivElement>(null);
  const initialised = useRef(false);

  const fetchScripts = async () => {
    try {
      const res = await fetch("/api/scripts");
      if (!res.ok) { setFetchError(`HTTP ${res.status}`); return; }
      const data: ScriptMeta[] = await res.json();
      setScripts(data);
      setFetchError(null);
      if (!initialised.current && data.length > 0) {
        initialised.current = true;
        setSelectedKey(data[0].key);
        setParamVals(Object.fromEntries(data[0].params.map((p) => [p.key, p.default])));
      }
    } catch (e) {
      setFetchError(`${e} — is Flask running?`);
    }
  };

  useEffect(() => {
    fetchScripts();
    const t = setInterval(fetchScripts, 2000);
    return () => clearInterval(t);
  }, []);

  // Stream script output; detect completion marker emitted by process_service
  useEffect(() => {
    const handler = (data: { key: string; line: string }) => {
      if (data.key === selectedKey) {
        setLogs((prev) => [...prev.slice(-999), data.line]);
        if (data.line.includes(`--- [${data.key}] finished ---`)) {
          setDoneKeys((prev) => new Set([...prev, data.key]));
        }
      }
    };
    socket.on("script_log", handler);
    return () => { socket.off("script_log", handler); };
  }, [selectedKey]);

  useEffect(() => {
    if (autoScroll) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs, autoScroll]);

  const selected = scripts.find((s) => s.key === selectedKey);

  const handleSelect = (key: string) => {
    setSelectedKey(key);
    const meta = scripts.find((s) => s.key === key);
    if (meta) {
      setParamVals(Object.fromEntries(meta.params.map((p) => [p.key, p.default])));
    }
    setLogs([]);
  };

  const setParam = (key: string, val: string) =>
    setParamVals((prev) => ({ ...prev, [key]: val }));

  const run = async () => {
    if (!selectedKey) return;
    setLogs([]);
    // Clear done state so results view hides until new run finishes
    setDoneKeys((prev) => { const s = new Set(prev); s.delete(selectedKey); return s; });
    await fetch(`/api/scripts/${selectedKey}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ params: paramVals }),
    });
    fetchScripts();
  };

  const stop = async () => {
    if (!selectedKey) return;
    await fetch(`/api/scripts/${selectedKey}/stop`, { method: "POST" });
    fetchScripts();
  };

  const isRunning  = selected?.running ?? false;
  const isDone     = doneKeys.has(selectedKey);
  const hasResults = logs.some((l) => /p95|p99|f1[- ]macro|macro avg|fpr|tpr/i.test(l));

  return (
    <div className="space-y-4">
      {fetchError && (
        <div className="bg-red-950/60 border border-red-700 rounded-lg px-4 py-3 text-sm text-red-300">
          <strong>API error:</strong> {fetchError}
        </div>
      )}

      {/* ── Script selector + description + params ── */}
      <div className="bg-slate-900 rounded-xl border border-slate-700 p-4 space-y-4">

        {/* Combo box row */}
        <div className="flex items-center gap-3">
          <label className="text-xs font-semibold text-slate-300 whitespace-nowrap shrink-0">
            Script
          </label>
          <select
            value={selectedKey}
            onChange={(e) => handleSelect(e.target.value)}
            disabled={isRunning}
            className="flex-1 bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-sky-500 disabled:opacity-50 cursor-pointer"
          >
            {scripts.length === 0 && (
              <option value="">Loading…</option>
            )}
            {scripts.map((s) => (
              <option key={s.key} value={s.key}>{s.name}</option>
            ))}
          </select>
          {selected && (
            <span className="text-[10px] bg-slate-800 text-slate-400 border border-slate-700 rounded px-2 py-1 whitespace-nowrap shrink-0">
              {selected.duration}
            </span>
          )}
        </div>

        {/* Description + "What this generates" */}
        {selected && (
          <div className="bg-slate-800/50 rounded-lg p-3 space-y-2.5">
            <p className="text-xs text-slate-400 leading-relaxed">{selected.description}</p>

            {selected.produces?.length > 0 && (
              <div className="border-t border-slate-700/60 pt-2.5 space-y-1.5">
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest">
                  What this generates
                </p>
                {selected.produces.map((item, i) => (
                  <div key={i} className="flex items-start gap-2 text-[11px] text-slate-300">
                    <span className="text-sky-500 mt-px shrink-0">▸</span>
                    {item}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Dynamic params */}
        {selected && selected.params.length > 0 && (
          <div className="border-t border-slate-800 pt-3 space-y-2">
            <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest">
              Parameters
            </p>
            <div className="grid grid-cols-2 gap-3">
              {selected.params.map((p) => (
                <div key={p.key} className="flex flex-col gap-1">
                  <label className="text-[10px] text-slate-400 font-medium">{p.label}</label>

                  {p.type === "select" ? (
                    <select
                      value={paramVals[p.key] ?? p.default}
                      onChange={(e) => setParam(p.key, e.target.value)}
                      disabled={isRunning}
                      className="bg-slate-800 border border-slate-600 rounded px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500 disabled:opacity-40 cursor-pointer"
                    >
                      {p.options?.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={p.type === "number" ? "number" : "text"}
                      value={paramVals[p.key] ?? p.default}
                      onChange={(e) => setParam(p.key, e.target.value)}
                      disabled={isRunning}
                      className="bg-slate-800 border border-slate-600 rounded px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500 disabled:opacity-40"
                      min={p.type === "number" ? 1 : undefined}
                    />
                  )}

                  {p.hint && (
                    <span className="text-[10px] text-slate-600 leading-tight">{p.hint}</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Run / Stop */}
        <div className="flex items-center gap-3 border-t border-slate-800 pt-3">
          {isRunning ? (
            <>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="text-xs text-emerald-400 font-medium">Running…</span>
              <button
                onClick={stop}
                className="ml-auto px-5 py-2 text-xs font-semibold rounded-lg bg-red-700 hover:bg-red-600 text-white transition-colors"
              >
                ■ Stop
              </button>
            </>
          ) : (
            <button
              onClick={run}
              disabled={!selectedKey || scripts.length === 0}
              className="ml-auto px-5 py-2 text-xs font-semibold rounded-lg bg-sky-700 hover:bg-sky-600 disabled:opacity-40 text-white transition-colors"
            >
              ▶ Run
            </button>
          )}
        </div>
      </div>

      {/* ── Output terminal ── */}
      <div className="bg-slate-900 rounded-xl border border-slate-700">
        <div className="flex items-center gap-3 px-4 py-2 border-b border-slate-700">
          <span className="text-xs font-semibold text-slate-200">Output</span>
          {selected && logs.length > 0 && (
            <span className="text-[10px] text-slate-500">— {selected.name}</span>
          )}
          {hasResults && (
            <span className="text-[10px] bg-emerald-900/60 text-emerald-400 border border-emerald-700 rounded px-2 py-0.5">
              ✓ Results ready
            </span>
          )}
          <div className="ml-auto flex items-center gap-4">
            <label className="flex items-center gap-1.5 text-[10px] text-slate-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
                className="w-3 h-3 accent-sky-500"
              />
              Auto-scroll
            </label>
            {logs.length > 0 && (
              <button
                onClick={() => setLogs([])}
                className="text-[10px] text-slate-500 hover:text-slate-300 transition-colors"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="h-72 overflow-y-auto p-3 font-mono text-[11px] leading-5 space-y-px">
          {logs.length === 0 ? (
            <p className="text-slate-600 italic">
              {fetchError
                ? "Fix the error above, then restart Flask."
                : "Select a script above and click ▶ Run…"}
            </p>
          ) : (
            logs.map((line, i) => (
              <div key={i} className={lineColor(line)}>{line || " "}</div>
            ))
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* ── Structured results (appear after script finishes) ── */}
      {selectedKey === "benchmark"        && <BenchmarkResultsView      isDone={isDone} />}
      {selectedKey === "evaluate"         && <EvaluateResultsView       logs={logs} isDone={isDone} />}
      {selectedKey === "setup_ditto"      && <DittoResultsView          logs={logs} />}
      {selectedKey === "threshold_sweep"  && <ThresholdSweepResultsView isDone={isDone} />}
    </div>
  );
}
