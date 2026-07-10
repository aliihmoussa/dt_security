import { useEffect, useState } from "react";
import { Device } from "../types";
import DeviceCard from "./DeviceCard";

interface Props {
  onDeviceClick: (id: string) => void;
}

export default function DeviceGrid({ onDeviceClick }: Props) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [resettingAll, setResettingAll] = useState(false);
  const [resetMsg, setResetMsg] = useState<string | null>(null);

  const fetchDevices = async () => {
    try {
      const res = await fetch("/api/devices");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setDevices(data);
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  };

  const handleReset = async (id: string) => {
    await fetch(`/api/reset/${id}`, { method: "POST" });
    setTimeout(fetchDevices, 500);
  };

  const handleResetAll = async () => {
    setResettingAll(true);
    setResetMsg(null);
    const res = await fetch("/api/reset-all", { method: "POST" });
    const data = await res.json();
    setResetMsg(`Reset ${data.reset} devices${data.failed ? ` (${data.failed} failed)` : ""}`);
    setResettingAll(false);
    setTimeout(() => { fetchDevices(); setResetMsg(null); }, 1000);
  };

  useEffect(() => {
    fetchDevices();
    const t = setInterval(fetchDevices, 2000);
    return () => clearInterval(t);
  }, []);

  const active   = devices.filter((d) => d.status === "active").length;
  const blocked  = devices.filter((d) => d.status === "blocked").length;
  const impaired = devices.filter((d) => !["active", "blocked"].includes(d.status)).length;

  return (
    <section className="bg-slate-900 rounded-xl p-4 border border-slate-700">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-4">
          <h2 className="font-semibold text-slate-100">Device Grid</h2>
          <div className="flex gap-3 text-xs text-slate-400">
            <span className="text-emerald-400">{active} active</span>
            <span className="text-red-400">{blocked} blocked</span>
            {impaired > 0 && <span className="text-amber-400">{impaired} impaired</span>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {resetMsg && <span className="text-xs text-slate-400">{resetMsg}</span>}
          <button
            onClick={handleResetAll}
            disabled={resettingAll}
            className="text-xs px-3 py-1.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-200 font-medium transition-colors disabled:opacity-40"
          >
            {resettingAll ? "Resetting…" : "Reset All"}
          </button>
        </div>
      </div>

      {error && <p className="text-red-400 text-xs mb-2">{error}</p>}

      <div className="grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-8 gap-2">
        {devices.map((d) => (
          <DeviceCard
            key={d.id}
            device={d}
            onReset={handleReset}
            onClick={onDeviceClick}
          />
        ))}
        {devices.length === 0 && !error && (
          <p className="col-span-full text-slate-500 text-sm">Loading devices…</p>
        )}
      </div>
      <p className="text-[10px] text-slate-600 mt-2">Click any card to inspect Ditto state</p>
    </section>
  );
}
