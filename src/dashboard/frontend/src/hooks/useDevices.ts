import { useEffect, useState } from "react";
import { Device } from "../types";

/**
 * Shared /api/devices poll — extracted from DeviceGrid so the 2D grid and
 * the 3D topology view consume one poll instead of each running their own
 * setInterval against the same endpoint.
 */
export function useDevices(intervalMs = 2000) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);

  const fetchDevices = async () => {
    try {
      const res = await fetch("/api/devices");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setDevices(data);
      setError(null);
      setLastUpdated(Date.now()); // only on success — "last updated" means last successful sync
    } catch (e) {
      setError(String(e));
    }
  };

  useEffect(() => {
    fetchDevices();
    const t = setInterval(fetchDevices, intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);

  return { devices, error, refetch: fetchDevices, lastUpdated };
}
