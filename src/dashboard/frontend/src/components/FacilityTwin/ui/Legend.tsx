/**
 * Collapsible legend explaining the facility's visual language — the one
 * thing a new viewer needs to reliably tell real security-monitored data
 * apart from illustrative simulation, across every layer this feature
 * added (real device status dots, simulated equipment status dots, and
 * the network topology's link styling). Absolutely positioned by the
 * parent (see FacilityTwin.tsx), same convention as CameraModeSwitcher.tsx
 * and FaultConsole.tsx.
 *
 * legendExpanded/toggleLegend have lived in facilityStore.ts's UiSlice
 * since Phase 2's initial scaffold; this is the first component to
 * actually read/write them.
 */
import { useFacilityStore } from "../store/facilityStore";
import { LINK_STYLE, CLOUD_BEAM_COLOR } from "../network/linkStyle";

const REAL_STATUS = [
  { label: "Active", color: "#34d399" },
  { label: "Anomaly flagged", color: "#facc15" },
  { label: "Throttled", color: "#fbbf24" },
  { label: "Isolated / blocked", color: "#f87171" },
];

const SIM_STATUS = [
  { label: "Nominal", color: "#22d3ee" },
  { label: "Faulted", color: "#f87171" },
];

function Dot({ color }: { color: string }) {
  return <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />;
}

function LineSample({ color, dashed }: { color: string; dashed?: boolean }) {
  return (
    <span
      className="inline-block w-4 h-0 shrink-0 align-middle"
      style={{
        borderTop: `2px ${dashed ? "dashed" : "solid"} ${color}`,
      }}
    />
  );
}

export default function Legend() {
  const legendExpanded = useFacilityStore((s) => s.legendExpanded);
  const toggleLegend = useFacilityStore((s) => s.toggleLegend);

  if (!legendExpanded) {
    return (
      <button
        type="button"
        onClick={toggleLegend}
        className="bg-slate-900/80 backdrop-blur border border-slate-700 rounded-lg px-2.5 py-1.5 text-[10px] font-mono uppercase tracking-wide text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
      >
        Legend
      </button>
    );
  }

  return (
    <div className="bg-slate-900/80 backdrop-blur border border-slate-700 rounded-lg p-2.5 w-56 text-[10px]">
      <div className="flex items-center justify-between mb-2">
        <span className="font-mono uppercase tracking-wide text-slate-400">Legend</span>
        <button
          type="button"
          onClick={toggleLegend}
          className="text-slate-500 hover:text-slate-200 text-sm leading-none px-1"
        >
          ×
        </button>
      </div>

      <div className="mb-2.5">
        <div className="text-slate-300 font-semibold mb-1">Real devices</div>
        <div className="text-slate-500 mb-1.5">
          40 security-monitored IoT devices — live Ditto/MQTT status, the actual research data.
        </div>
        <div className="flex flex-col gap-1">
          {REAL_STATUS.map((s) => (
            <div key={s.label} className="flex items-center gap-1.5">
              <Dot color={s.color} />
              <span className="text-slate-400">{s.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="mb-2.5">
        <div className="text-slate-300 font-semibold mb-1">Simulated equipment</div>
        <div className="text-slate-500 mb-1.5">
          Illustrative machinery (tanks, motors, conveyors…) with no basis in captured
          data — never confuse with the above. Always marked with a{" "}
          <span className="text-red-300">SIMULATED</span> badge in its own panels.
        </div>
        <div className="flex flex-col gap-1">
          {SIM_STATUS.map((s) => (
            <div key={s.label} className="flex items-center gap-1.5">
              <Dot color={s.color} />
              <span className="text-slate-400">{s.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="text-slate-300 font-semibold mb-1">Network links</div>
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1.5">
            <LineSample color={LINK_STYLE.local.color} />
            <span className="text-slate-400">Local — device to hub (MQTT)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <LineSample color={LINK_STYLE.backbone.color} />
            <span className="text-slate-400">Backbone — hub to broker</span>
          </div>
          <div className="flex items-center gap-1.5">
            <LineSample color={LINK_STYLE.wireless.color} dashed />
            <span className="text-slate-400">Wireless — inferred, not confirmed</span>
          </div>
          <div className="flex items-center gap-1.5">
            <LineSample color={CLOUD_BEAM_COLOR} />
            <span className="text-slate-400">Cloud uplink — broker to backend</span>
          </div>
        </div>
      </div>
    </div>
  );
}
