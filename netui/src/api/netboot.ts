// FlintStone: which netboot.xyz loaders the image has
// (build/files/usr/share/rpcd/ucode/flintstone). An error (plain netui, no
// FlintStone plugin) hides the Network boot card.

import { useQuery } from '@tanstack/react-query';
import { read } from './ubus';

export interface NetbootStatus {
  dir: string;
  files: string[];
}

export const netbootKey = ['flintstone.netboot', 'status'] as const;

export const useNetboot = () =>
  useQuery({ queryKey: netbootKey, queryFn: () => read<NetbootStatus>('flintstone.netboot', 'status'), retry: false, staleTime: Infinity });
