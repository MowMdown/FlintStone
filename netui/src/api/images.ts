// FlintStone: stored OS images and rollback (build/files/usr/libexec/flintstone/images).
// An error (plain netui, no FlintStone plugin) hides it all.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { call, read } from './ubus';

export interface StoredImage {
  version?: string;
  revision?: string;
  /** Unix seconds. */
  stored?: number;
  size?: number;
}

export interface ImagesStatus {
  running: { version?: string; revision?: string; flintstone?: string | null };
  current: StoredImage | null;
  previous: StoredImage | null;
  /** After an upgrade, until Keep: seconds before it rolls back (null: countdown not started yet). */
  pending: { seconds_left: number | null } | null;
  /** Packages added before the last upgrade, being put back after it. */
  packages?: { waiting: string[]; failed: string[]; running: boolean } | null;
}

export const imagesKey = ['flintstone.images', 'status'] as const;

async function check(r: { error?: string } | undefined) {
  if (r?.error) throw new Error(r.error);
}

export function useImages() {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: imagesKey,
    queryFn: () => read<ImagesStatus>('flintstone.images', 'status'),
    refetchInterval: (q) => (q.state.data?.pending ? 15_000 : false),
    retry: false,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: imagesKey });
  return {
    status,
    confirm: async () => {
      await check(await call('flintstone.images', 'confirm'));
      await refresh();
    },
    /** Flashing starts two seconds after this returns. */
    rollback: async () => check(await call('flintstone.images', 'rollback')),
    /** Keep the uploaded /tmp/firmware.bin as the current image. */
    store: async () => {
      await check(await call('flintstone.images', 'store', {}, { timeoutMs: 60_000 }));
      await refresh();
    },
  };
}
