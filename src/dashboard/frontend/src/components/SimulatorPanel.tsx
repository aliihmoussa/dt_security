import { useState } from "react";
import { SimulatorConfig } from "../types";

const ATTACK_TYPES = ["ddos", "dos", "recon", "bruteforce", "mitm", "malware", "web"];
const DEVICES = Array.from({ length: 40 }, (_, i) => `sensor_device_${String(i + 1).padStart(2, "0")}`);

interface Props {
  detectorRunning: boolean;
  onDetectorStart: () => void;
  onDetectorStop: () => void;
}

export default function SimulatorPanel({ detectorRunning, onDetectorStart, onDetectorStop }: Props) {
  const [config, setConfig] = useState<SimulatorConfig>({
    mode: "benign",
    attack_type: "ddos",
    rows: 60,
    speed: 0.5,
    device: "sensor_device_03",
  });
  const [simRunning, setSimRunning] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const set = <K extends keyof SimulatorConfig>(k: K, v: SimulatorConfig[K]) =>
    setConfig((c) => ({ ...c, [k]: v }));

  const startSim = async () => {
    const res = await fetch("/api/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config),
    });
    const data = await res.json();
    if (res.ok) {
      setSimRunning(true);
      setStatus(`PID ${data.pid} started`);
    } else {
      setStatus(`Error: ${data.error}`);
    }
  };

  const stopSim = async () => {
    await fetch("/api/simulate/stop", { method: "POST" });
    setSimRunning(false);
    setStatus("Simulator stopped.");
  };

  return (
    <section className="bg-slate-900 rounded-xl p-4 border border-slate-700 space-y-4">
      {/* Detector control */}
      <div>
        <h2 className="font-semibold text-slate-100 mb-2">Detector</h2>
        <div className="flex gap-2 items-center">
          <div className={`w-2 h-2 rounded-full ${detectorRunning ? "bg-emerald-400" : "bg-slate-600"}`} />
          <span className="text-xs text-slate-400">{detectorRunning ? "Running" : "Stopped"}</span>
          <button
            onClick={detectorRunning ? onDetectorStop : onDetectorStart}
            className={`ml-auto text-xs px-3 py-1.5 rounded font-semibold transition-colors
              ${detectorRunning
                ? "bg-red-700 hover:bg-red-600 text-white"
                : "bg-emerald-700 hover:bg-emerald-600 text-white"}`}
          >
            {detectorRunning ? "Stop Detector" : "Start Detector"}
          </button>
        </div>
      </div>

      <hr className="border-slate-700" />

      {/* Simulator controls */}
      <div>
        <h2 className="font-semibold text-slate-100 mb-3">Simulator</h2>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <label className="flex flex-col gap-1 text-slate-400">
            Mode
            <select
              value={config.mode}
              onChange={(e) => set("mode", e.target.value as SimulatorConfig["mode"])}
              className="bg-slate-800 border border-slate-600 rounded px-2 py-1.5 text-slate-200"
            >
              <option value="benign">Benign warmup</option>
              <option value="attack">Attack injection</option>
              <option value="mixed">Mixed</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-slate-400">
            Attack type
            <select
              value={config.attack_type}
              onChange={(e) => set("attack_type", e.target.value)}
              disabled={config.mode === "benign"}
              className="bg-slate-800 border border-slate-600 rounded px-2 py-1.5 text-slate-200 disabled:opacity-40"
            >
              {ATTACK_TYPES.map((t) => (
                <option key={t} value={t}>{t.toUpperCase()}</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-slate-400">
            Device
            <select
              value={config.device}
              onChange={(e) => set("device", e.target.value)}
              className="bg-slate-800 border border-slate-600 rounded px-2 py-1.5 text-slate-200"
            >
              {DEVICES.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-slate-400">
            Rows
            <input
              type="number"
              min={10}
              max={500}
              value={config.rows}
              onChange={(e) => set("rows", Number(e.target.value))}
              className="bg-slate-800 border border-slate-600 rounded px-2 py-1.5 text-slate-200"
            />
          </label>

          <label className="flex flex-col gap-1 text-slate-400 col-span-2">
            Speed (s/row): {config.speed}
            <input
              type="range"
              min={0.1}
              max={2.0}
              step={0.1}
              value={config.speed}
              onChange={(e) => set("speed", Number(e.target.value))}
              className="w-full accent-blue-500"
            />
          </label>
        </div>

        <div className="flex gap-2 mt-3 items-center">
          <button
            onClick={simRunning ? stopSim : startSim}
            className={`text-xs px-4 py-1.5 rounded font-semibold transition-colors
              ${simRunning
                ? "bg-red-700 hover:bg-red-600 text-white"
                : "bg-blue-700 hover:bg-blue-600 text-white"}`}
          >
            {simRunning ? "Stop" : "Run Simulator"}
          </button>
          {status && <span className="text-slate-400 text-xs">{status}</span>}
        </div>
      </div>
    </section>
  );
}
