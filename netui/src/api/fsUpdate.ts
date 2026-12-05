// FlintStone: firmware updates from GitHub releases published by the builder
// (build/files/usr/libexec/flintstone/update). Errors come back as { error }.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { call, read } from './ubus';

export interface LatestBuild {
  tag: string | null;
  name?: string;
  published?: string;
  image?: string;
  size?: number;
  newer: boolean;
  /** Epoch seconds. */
  checked: number;
}

export interface UpdateStatus {
  /** This build's tag; empty for a build without one (before updates existed). */
  tag: string;
  target: string;
  /** owner/repo checked for updates; empty when the build has none. */
  repo: string;
  latest: LatestBuild | null;
  state: 'idle' | 'downloading' | 'verifying' | 'installing' | 'error';
  error: string | null;
  /** Bytes of the image downloaded so far (while downloading); latest.size is the whole. */
  downloaded?: number;
}

/** The router is working on an update: show the update screen. */
export const updating = (s: UpdateStatus['state'] | undefined) => s === 'downloading' || s === 'verifying' || s === 'installing';

export const updateKey = ['flintstone.update', 'status'] as const;

function check<T extends { error?: string }>(r: T): T {
  if (r?.error) throw new Error(r.error);
  return r;
}

export function useUpdate() {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: updateKey,
    queryFn: async () => check(await read<UpdateStatus & { error?: string }>('flintstone.update', 'status')) as UpdateStatus,
    refetchInterval: (q) => (updating(q.state.data?.state) ? 1_000 : false),
    retry: false,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: updateKey });
  return {
    status,
    check: async () => {
      check(await call<LatestBuild & { error?: string }>('flintstone.update', 'check', {}, { timeoutMs: 30_000 }));
      await refresh();
    },
    install: async () => {
      check(await call<{ error?: string }>('flintstone.update', 'install'));
      await refresh();
    },
  };
}
