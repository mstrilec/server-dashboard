import type { SystemInfo } from '@sd/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/** Static host facts (hostname, kernel, docker, zone); they change only with a reboot. */
export function useSystemInfo() {
  return useQuery({
    queryKey: ['system'],
    queryFn: () => api<SystemInfo>('/api/system'),
    staleTime: 10 * 60_000,
  });
}
