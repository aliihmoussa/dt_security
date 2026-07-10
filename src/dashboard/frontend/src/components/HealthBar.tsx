import { useEffect, useState } from "react";

interface ServiceStatus {
  ok: boolean;
  detail: string;
}

interface HealthResponse {
  ok: boolean;
  services: {
    ditto: ServiceStatus;
    influxdb: ServiceStatus;
    mqtt: ServiceStatus;
  };
}

const LABELS: Record<string, string> = {
  ditto:    "Ditto",
  influxdb: "InfluxDB",
  mqtt:     "MQTT",
};

export default function HealthBar() {
  const [health, setHealth] = useState<HealthResponse | null>(null);

  const check = async () => {
    try {
      const res = await fetch("/api/health");
      setHealth(await res.json());
    } catch {
      setHealth(null);
    }
  };

  useEffect(() => {
    check();
    const t = setInterval(check, 10_000);
    return () => clearInterval(t);
  }, []);

  if (!health) {
    return (
      <div className="flex items-center gap-1 text-xs text-slate-500">
        <div className="w-2 h-2 rounded-full bg-slate-600 animate-pulse" />
        Checking services…
      </div>
    );
  }

  return (
    <div className="flex items-center gap-4 text-xs">
      {Object.entries(health.services).map(([key, svc]) => (
        <div key={key} className="flex items-center gap-1.5" title={svc.detail}>
          <div className={`w-2 h-2 rounded-full ${svc.ok ? "bg-emerald-400" : "bg-red-500"}`} />
          <span className={svc.ok ? "text-slate-400" : "text-red-400"}>
            {LABELS[key] ?? key}
          </span>
        </div>
      ))}
    </div>
  );
}
