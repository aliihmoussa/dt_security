import { Device } from "../types";

interface Props {
  device: Device;
  onReset: (id: string) => void;
  onClick: (id: string) => void;
}

const STATUS_COLORS: Record<string, string> = {
  active:       "bg-emerald-900/60 border-emerald-500",
  blocked:      "bg-red-900/60 border-red-500",
  rate_limited: "bg-amber-900/60 border-amber-500",
  lock_mqtt:    "bg-orange-900/60 border-orange-500",
  quarantine:   "bg-purple-900/60 border-purple-500",
};

const STATUS_BADGE: Record<string, string> = {
  active:       "bg-emerald-500 text-white",
  blocked:      "bg-red-600 text-white",
  rate_limited: "bg-amber-500 text-black",
  lock_mqtt:    "bg-orange-500 text-black",
  quarantine:   "bg-purple-600 text-white",
};

const ATTACK_COLORS: Record<string, string> = {
  ddos:       "text-red-400",
  dos:        "text-red-400",
  malware:    "text-red-500",
  mitm:       "text-purple-400",
  recon:      "text-yellow-400",
  bruteforce: "text-orange-400",
  web:        "text-orange-300",
  benign:     "text-emerald-400",
};

export default function DeviceCard({ device, onReset, onClick }: Props) {
  const borderCls = STATUS_COLORS[device.status] ?? "bg-slate-800/60 border-slate-600";
  const badgeCls  = STATUS_BADGE[device.status]  ?? "bg-slate-500 text-white";
  const attackCls = ATTACK_COLORS[device.attack_type ?? ""] ?? "text-slate-400";

  return (
    <div
      className={`rounded-lg border p-3 flex flex-col gap-1 text-xs cursor-pointer hover:brightness-110 transition-all ${borderCls}`}
      onClick={() => onClick(device.id)}
    >
      <div className="flex justify-between items-start">
        <span className="font-semibold text-slate-200 truncate">{device.id.replace("sensor_device_", "dev")}</span>
        {device.criticality === "critical" && (
          <span className="text-[10px] bg-yellow-600 text-black rounded px-1 font-bold ml-1">CRIT</span>
        )}
      </div>

      {device.device_name && (
        <span className="text-[10px] text-slate-500 truncate -mt-0.5">{device.device_name}</span>
      )}

      <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold w-fit ${badgeCls}`}>
        {device.status.toUpperCase().replace("_", " ")}
      </span>

      {device.attack_type && (
        <span className={`font-mono font-semibold ${attackCls}`}>
          {device.attack_type.toUpperCase()}
          {device.confidence != null && (
            <span className="text-slate-400 font-normal ml-1">
              {(device.confidence * 100).toFixed(1)}%
            </span>
          )}
        </span>
      )}

      {device.status !== "active" && (
        <button
          onClick={(e) => { e.stopPropagation(); onReset(device.id); }}
          className="mt-1 text-[10px] bg-slate-700 hover:bg-slate-600 text-slate-200 rounded px-2 py-0.5 transition-colors"
        >
          Reset
        </button>
      )}
    </div>
  );
}
