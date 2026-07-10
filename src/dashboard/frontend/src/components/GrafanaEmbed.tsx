import { useState } from "react";

const GRAFANA_BASE = "http://localhost:3000";
const DASHBOARD_UID = "iiot-ids";

interface PanelOption {
  id: "full" | number;
  label: string;
  height?: string;
}

const PANELS: PanelOption[] = [
  { id: "full",  label: "Full Dashboard" },
  { id: 4,       label: "Total Alerts",      height: "200px" },
  { id: 5,       label: "Blocked Devices",   height: "200px" },
  { id: 6,       label: "P95 Latency",       height: "200px" },
  { id: 7,       label: "Last Attack",       height: "200px" },
  { id: 1,       label: "Sensor Stream",     height: "400px" },
  { id: 2,       label: "Attack Alerts",     height: "400px" },
  { id: 3,       label: "SHAP Features",     height: "400px" },
];

function buildUrl(selected: "full" | number, refresh = "10s"): string {
  const params = `orgId=1&theme=dark&refresh=${refresh}`;
  if (selected === "full") {
    return `${GRAFANA_BASE}/d/${DASHBOARD_UID}/iiot-ids?${params}&kiosk=tv`;
  }
  return `${GRAFANA_BASE}/d-solo/${DASHBOARD_UID}/iiot-ids?${params}&panelId=${selected}`;
}

export default function GrafanaEmbed() {
  const [selected, setSelected] = useState<"full" | number>("full");

  const panelMeta = PANELS.find((p) => p.id === selected);
  const iframeHeight = selected === "full" ? "100%" : (panelMeta?.height ?? "350px");
  const url = buildUrl(selected);

  return (
    <div className="bg-slate-900 rounded-xl border border-slate-700 flex flex-col" style={{ height: "82vh" }}>
      {/* Toolbar */}
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-700 flex-wrap shrink-0">
        <span className="text-sm font-semibold text-slate-100 mr-1">Grafana</span>
        <div className="flex flex-wrap gap-1.5">
          {PANELS.map((p) => (
            <button
              key={p.id}
              onClick={() => setSelected(p.id)}
              className={`text-xs px-2.5 py-1 rounded transition-colors ${
                selected === p.id
                  ? "bg-orange-600 text-white font-medium"
                  : "bg-slate-700 hover:bg-slate-600 text-slate-300"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <a
          href={`${GRAFANA_BASE}/d/${DASHBOARD_UID}/iiot-ids`}
          target="_blank"
          rel="noreferrer"
          className="ml-auto text-xs text-slate-400 hover:text-slate-200 whitespace-nowrap transition-colors"
        >
          Open Grafana ↗
        </a>
      </div>

      {/* Grafana iframe */}
      <div className={`flex-1 overflow-hidden rounded-b-xl ${selected !== "full" ? "flex items-center justify-center" : ""}`}>
        <iframe
          key={url}
          src={url}
          title={`Grafana — ${panelMeta?.label ?? "Dashboard"}`}
          className="w-full rounded-b-xl"
          style={{
            height: iframeHeight,
            border: "none",
          }}
          allowFullScreen
        />
      </div>

      {/* Note shown only when Grafana is not yet configured for embedding */}
      <p className="text-[10px] text-slate-600 px-4 pb-2 shrink-0">
        Requires Grafana with anonymous access enabled.{" "}
        <code className="bg-slate-800 px-1 rounded">docker compose up -d grafana</code> after updating docker-compose.yml.
      </p>
    </div>
  );
}
