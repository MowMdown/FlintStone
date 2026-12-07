// FlintStone: router, access point or hotel mode (build/files/usr/share/rpcd/ucode/flintstone).
// Undefined data with an error means plain netui without FlintStone: hide it all.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { call, read } from './ubus';

export type OperatingMode = 'router' | 'ap' | 'hotel';

/**
 * Hotel mode's login watcher (/usr/libexec/flintstone/hotel): online; login
 * (the hotel's sign-in page is needed, AdGuard and VPNs paused); no_internet
 * (login mode off); connecting (not on the hotel's network yet).
 */
export type HotelState = 'online' | 'login' | 'no_internet' | 'connecting';

export interface HotelStatus {
  state: HotelState;
  /** The sign-in page (where the probe was sent), while not online. */
  portal: string | null;
  /** Router's clock, Unix seconds: in this state since. */
  since: number;
}

export interface ModeStatus {
  mode: OperatingMode;
  /** Unix seconds: back to router mode then, unless confirmed. */
  pending: number | null;
  /** Router's clock, to turn `pending` into a countdown. */
  now: number;
  /** In AP mode: the LAN address router mode comes back with. */
  router_ip: string | null;
  /** In hotel mode only. */
  hotel?: HotelStatus | null;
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
    refetchInterval: (q) => (q.state.data?.pending || q.state.data?.mode === 'hotel' ? 15_000 : false),
    retry: false,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: modeKey });
  return {
    status,
    /** The network reloads two seconds after this returns. */
    set: async (mode: OperatingMode) => check(await call('flintstone.mode', 'set', { mode })),
    refresh,
    confirm: async () => {
      await check(await call('flintstone.mode', 'confirm'));
      await refresh();
    },
  };
}
