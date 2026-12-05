// FlintStone: AdGuard Home status (build/files/usr/share/rpcd/ucode/flintstone).
// An error (plain netui, no FlintStone plugin) hides the AdGuard card.

import { useQuery } from '@tanstack/react-query';
import { read } from './ubus';

export interface AdGuardStatus {
  installed: boolean;
  running: boolean;
  /** Its config file, and the ports read from it (null when not found). */
  config?: string | null;
  web_port?: number | null;
  dns_port?: number | null;
}

export const adguardKey = ['flintstone.adguard', 'status'] as const;

export function useAdGuard() {
  return useQuery({
    queryKey: adguardKey,
    queryFn: () => read<AdGuardStatus>('flintstone.adguard', 'status'),
    refetchInterval: 30_000,
    retry: false,
  });
}
