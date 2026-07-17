import { useEffect } from "react";
import { useDevices } from "../../../hooks/useDevices";
import socket from "../../../socket";
import { Alert } from "../../../types";
import { useFacilityStore } from "../store/facilityStore";

const FLASH_DURATION_MS = 2_000;
const SWEEP_INTERVAL_MS = 500;

/**
 * One-directional bridge: real device/alert data -> facilityStore.
 * Calls the exact same useDevices()/socket "alert" pattern Topology3D.tsx
 * already uses — this hook doesn't own the data, it just mirrors it into
 * the store. This is the ONLY file allowed to write realDevicesSlice; that
 * exclusivity (see facilityStore.ts's house rules) is what makes the real-
 * vs-simulated separation structural rather than a visual convention.
 */
export function useSyncRealDevicesToStore(): void {
  const { devices } = useDevices();
  const setRealDevices = useFacilityStore((s) => s._setRealDevices);
  const flashAlert = useFacilityStore((s) => s._flashAlert);
  const sweepExpiredFlashes = useFacilityStore((s) => s._sweepExpiredFlashes);
  const setAlerts = useFacilityStore((s) => s._setAlerts);
  const pushAlert = useFacilityStore((s) => s._pushAlert);

  useEffect(() => {
    setRealDevices(devices);
  }, [devices, setRealDevices]);

  // Initial alert history load — same /api/alerts endpoint Topology3D.tsx
  // uses, needed so deriveDisplayStatus's 30s "recently flagged" window is
  // correct on first render, not just for alerts that arrive after mount.
  useEffect(() => {
    fetch("/api/alerts")
      .then((r) => r.json())
      .then((data) => setAlerts(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, [setAlerts]);

  useEffect(() => {
    const handler = (alert: Alert) => {
      pushAlert(alert);
      flashAlert(alert.device_id, Date.now() + FLASH_DURATION_MS);
    };
    socket.on("alert", handler);
    return () => { socket.off("alert", handler); };
  }, [flashAlert, pushAlert]);

  useEffect(() => {
    const t = setInterval(() => sweepExpiredFlashes(Date.now()), SWEEP_INTERVAL_MS);
    return () => clearInterval(t);
  }, [sweepExpiredFlashes]);
}
