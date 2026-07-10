import { useEffect, useRef, useState } from "react";
import socket from "../socket";

interface Props {
  title: string;
  eventName: "det_log" | "sim_log";
  maxLines?: number;
}

const LEVEL_COLORS: Record<string, string> = {
  SUCCESS: "text-emerald-400",
  WARNING: "text-amber-400",
  ANOMALY: "text-red-400",
  ERROR:   "text-red-500",
  INFO:    "text-slate-300",
  DEBUG:   "text-slate-500",
};

function colorize(line: string): string {
  for (const [key, cls] of Object.entries(LEVEL_COLORS)) {
    if (line.includes(key)) return cls;
  }
  return "text-slate-400";
}

export default function TerminalLog({ title, eventName, maxLines = 200 }: Props) {
  const [lines, setLines] = useState<string[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  useEffect(() => {
    const handler = (data: { line: string }) => {
      setLines((prev) => [...prev, data.line].slice(-maxLines));
    };
    socket.on(eventName, handler);
    return () => { socket.off(eventName, handler); };
  }, [eventName, maxLines]);

  useEffect(() => {
    if (autoScroll) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [lines, autoScroll]);

  const clear = () => setLines([]);

  return (
    <section className="bg-slate-950 rounded-xl border border-slate-700 flex flex-col">
      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-700">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-slate-600" />
          <h2 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">{title}</h2>
        </div>
        <div className="flex items-center gap-3 text-[10px] text-slate-500">
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="accent-blue-500"
            />
            auto-scroll
          </label>
          <button onClick={clear} className="hover:text-slate-300 transition-colors">clear</button>
        </div>
      </div>

      <div className="overflow-y-auto h-48 px-4 py-2 font-mono text-[11px] leading-relaxed">
        {lines.length === 0 && (
          <span className="text-slate-600">Waiting for output…</span>
        )}
        {lines.map((line, i) => (
          <div key={i} className={colorize(line)}>
            {line}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </section>
  );
}
