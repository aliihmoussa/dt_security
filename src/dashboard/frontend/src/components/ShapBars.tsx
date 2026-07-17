import { ShapEntry } from "../types";

interface Props {
  shap: ShapEntry[];
}

/**
 * The feature-bar rendering extracted from ShapPanel so DeviceDrawer's
 * per-device SHAP section can reuse it without duplicating the markup.
 */
export default function ShapBars({ shap }: Props) {
  const maxAbsPct = Math.max(...shap.map((s) => s.shap_abspct), 1);

  return (
    <div className="space-y-4">
      {shap.map((s) => {
        const isPos    = s.direction === "positive";
        const barColor = isPos ? "bg-emerald-500" : "bg-red-500";
        const pctText  = `${s.shap_pct > 0 ? "+" : ""}${s.shap_pct.toFixed(1)}%`;
        const pctColor = isPos ? "text-emerald-400" : "text-red-400";
        const barWidth = `${(s.shap_abspct / maxAbsPct) * 100}%`;
        const icon     = isPos ? "▲" : "▼";

        return (
          <div key={`${s.rank}-${s.feature}`}>
            {/* Feature name + percentage */}
            <div className="flex items-baseline justify-between mb-1 gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className={`text-[10px] font-bold ${pctColor} shrink-0`}>{icon}</span>
                <span className="text-[11px] text-slate-300 truncate" title={s.feature}>
                  {s.feature}
                </span>
              </div>
              <span className={`text-xs font-mono font-bold whitespace-nowrap ${pctColor}`}>
                {pctText}
              </span>
            </div>

            {/* Bar */}
            <div className="h-2 bg-slate-800 rounded-full overflow-hidden mb-1">
              <div
                className={`h-full ${barColor} rounded-full transition-all duration-500`}
                style={{ width: barWidth }}
              />
            </div>

            {/* Human label */}
            <p className="text-[10px] text-slate-600 leading-tight">{s.human_label}</p>
          </div>
        );
      })}
    </div>
  );
}
