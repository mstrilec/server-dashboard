import type { SmartReport } from '@sd/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/** NVMe health from the host's hourly smartctl dump; the file changes slowly. */
export function useSmart() {
  return useQuery({
    queryKey: ['smart'],
    queryFn: () => api<SmartReport>('/api/disk/smart'),
    refetchInterval: 5 * 60_000,
  });
}

/** 4120 → '4 120' (a plain space, so the text is the same in every locale and ICU build). */
export function groupThousands(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** `знос 3% · 4 120 год · 34°C`; a missing temperature is left out. */
export function smartSummary(r: Extract<SmartReport, { readable: true }>): string {
  const parts = [`знос ${r.wearPercent}%`, `${groupThousands(r.powerOnHours)} год`];
  if (r.temperatureC !== null) parts.push(`${r.temperatureC}°C`);
  return parts.join(' · ');
}
