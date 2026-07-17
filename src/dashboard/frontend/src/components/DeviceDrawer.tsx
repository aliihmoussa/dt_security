import { useEffect, useRef, useState } from "react";
import { ShapEntry } from "../types";
import ShapBars from "./ShapBars";

interface DeviceDetail {
  id: string;
  thing_id: string;
  status: string;
  attack_type: string | null;
  confidence: number | null;
  mse: number | null;
  last_updated: string | null;
  max_pkt_per_sec: number | null;
  quarantine_since: string | null;
  criticality: string;
  device_name: string | null;
  category: string;
}

interface Props {
  deviceId: string | null;
  onClose: () => void;
  /** Optional — omitted callers (e.g. a future standalone use of this drawer) just don't get the link. */
  onViewInFacility?: (deviceId: string) => void;
}

const STATUS_COLORS: Record<string, string> = {
  active:       "text-emerald-400",
  blocked:      "text-red-400",
  rate_limited: "text-amber-400",
  lock_mqtt:    "text-orange-400",
  quarantine:   "text-purple-400",
};

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between py-1.5 border-b border-slate-800 text-xs">
      <span className="text-slate-500">{label}</span>
      <span className="text-slate-200 font-mono text-right ml-4 break-all">{value ?? "—"}</span>
    </div>
  );
}

export default function DeviceDrawer({ deviceId, onClose, onViewInFacility }: Props) {
  const [detail, setDetail] = useState<DeviceDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [shap, setShap] = useState<ShapEntry[]>([]);

  useEffect(() => {
    if (!deviceId) return;
    setDetail(null);
    setResetMsg(null);
    setLoading(true);
    fetch(`/api/devices/${deviceId}`)
      .then((r) => r.json())
      .then(setDetail)
      .catch(() => setDetail(null))
      .finally(() => setLoading(false));
  }, [deviceId]);

  useEffect(() => {
    if (!deviceId) { setShap([]); return; }
    fetch(`/api/shap?device_id=${deviceId}`)
      .then((r) => r.json())
      .then((data) => setShap(Array.isArray(data) ? data : []))
      .catch(() => setShap([]));
  }, [deviceId]);

  const handleReset = async () => {
    if (!deviceId) return;
    setResetMsg("Resetting…");
    const res = await fetch(`/api/reset/${deviceId}`, { method: "POST" });
    if (res.ok) {
      setResetMsg("Reset sent. Refreshing…");
      setTimeout(() => {
        fetch(`/api/devices/${deviceId}`)
          .then((r) => r.json())
          .then(setDetail)
          .finally(() => setResetMsg(null));
      }, 800);
    } else {
      setResetMsg("Reset failed.");
    }
  };

  // Holds the last non-null id across the close animation so the header
  // doesn't blank out while the drawer is still sliding away — `deviceId`
  // itself goes null synchronously on close, well before the CSS transition
  // finishes. Computed during render (not an effect) so it's already
  // correct on the very first open, not one frame late.
  const prevIdRef = useRef<string | null>(null);
  if (deviceId) prevIdRef.current = deviceId;
  const displayId = deviceId ?? prevIdRef.current;
  const isOpen = !!deviceId;

  return (
    <>
      {/* Backdrop */}
      <div
        className={`fixed inset-0 bg-black/50 z-40 transition-opacity duration-300 ${
          isOpen ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
        onClick={onClose}
      />

      {/* Drawer */}
      <div
        className={`fixed right-0 top-0 h-full w-80 bg-slate-900 border-l border-slate-700 z-50 flex flex-col shadow-2xl transition-transform duration-300 ease-out ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700">
          <div>
            <h2 className="font-semibold text-slate-100 text-sm">{displayId}</h2>
            {detail?.device_name && (
              <p className="text-xs text-sky-400 mt-0.5">{detail.device_name}</p>
            )}
            <p className="text-[10px] text-slate-500 font-mono mt-0.5">
              factory:{displayId}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-200 text-xl leading-none"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading && <p className="text-slate-500 text-xs">Loading Ditto state…</p>}

          {detail && (
            <>
              <Row
                label="Status"
                value={
                  <span className={`font-bold ${STATUS_COLORS[detail.status] ?? "text-slate-300"}`}>
                    {detail.status.toUpperCase().replace("_", " ")}
                  </span>
                }
              />
              <Row label="Criticality" value={
                <span className={detail.criticality === "critical" ? "text-yellow-400 font-bold" : "text-slate-400"}>
                  {detail.criticality}
                </span>
              } />
              <Row label="Category" value={detail.category.replace("_", " ")} />
              <Row label="Attack type"  value={detail.attack_type?.toUpperCase()} />
              <Row
                label="Confidence"
                value={detail.confidence != null
                  ? `${(detail.confidence * 100).toFixed(2)}%`
                  : null}
              />
              <Row
                label="MSE"
                value={detail.mse != null ? detail.mse.toFixed(4) : null}
              />
              <Row
                label="Rate limit (pps)"
                value={detail.max_pkt_per_sec}
              />
              <Row
                label="Quarantine since"
                value={detail.quarantine_since
                  ? new Date(detail.quarantine_since).toLocaleString()
                  : null}
              />
              <Row
                label="Last updated"
                value={detail.last_updated
                  ? new Date(detail.last_updated).toLocaleString()
                  : null}
              />
              <Row label="Thing ID" value={detail.thing_id} />

              {shap.length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-800">
                  <h3 className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide mb-3">
                    SHAP Attribution · Top 3
                  </h3>
                  <ShapBars shap={shap} />
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-700 space-y-2">
          {resetMsg && (
            <p className="text-xs text-slate-400">{resetMsg}</p>
          )}
          {onViewInFacility && deviceId && (
            <button
              onClick={() => onViewInFacility(deviceId)}
              className="w-full py-2 text-sm font-semibold rounded transition-colors
                bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            >
              View in 3D facility
            </button>
          )}
          <button
            onClick={handleReset}
            disabled={detail?.status === "active"}
            className="w-full py-2 text-sm font-semibold rounded transition-colors
              bg-emerald-800 hover:bg-emerald-700 text-white
              disabled:opacity-30 disabled:cursor-not-allowed"
          >
            Reset to Active
          </button>
        </div>
      </div>
    </>
  );
}
