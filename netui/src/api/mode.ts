// FlintStone: router or access point mode (build/files/usr/share/rpcd/ucode/flintstone).
// Undefined data with an error means plain netui without FlintStone: hide it all.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { call, read } from './ubus';

export type OperatingMode = 'router' | 'ap';

export interface ModeStatus {
  mode: OperatingMode;
  /** Unix seconds: back to router mode then, unless confirmed. */
  pending: number | null;
  /** Router's clock, to turn `pending` into a countdown. */
  now: number;
  /** In AP mode: the LAN address router mode comes back with. */
  router_ip: string | null;
}

export const modeKey = ['flintstone.mode', 'status'] as const;

async function check(r: { error?: string } | undefined) {
  if (r?.error) throw new Error(r.error);
}

export function useMode() {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: modeKey,
    queryFn: () => read<ModeStatus>('flintstone.mode', 'status'),
    refetchInterval: (q) => (q.state.data?.pending ? 15_000 : false),
    retry: false,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: modeKey });
  return {
    status,
    /** The network reloads two seconds after this returns. */
    set: async (mode: OperatingMode) => check(await call('flintstone.mode', 'set', { mode })),
    confirm: async () => {
      await check(await call('flintstone.mode', 'confirm'));
      await refresh();
    },
  };
}
