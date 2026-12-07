// FlintStone: firmware updates from GitHub releases published by the builder
// (build/files/usr/libexec/flintstone/update). Errors come back as { error }.

import { useState } from 'preact/hooks';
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
  /** The LAN address a fresh install of this build comes up at (builds before it: absent). */
  lan?: string;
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

/**
 * Install the image uploaded by hand (/tmp/firmware.bin) the way install does,
 * in the background: through rpcd's file exec, sysupgrade is killed after
 * rpcd's timeout while it still saves settings.
 */
export async function flashUploaded(fresh = false): Promise<void> {
  check(await call<{ error?: string }>('flintstone.update', 'flash', { fresh }));
}

export function useUpdate() {
  const qc = useQueryClient();
  // From the click until the router reports the install: it runs in the
  // background, so the first status after it can still read idle.
  const [started, setStarted] = useState(0);
  const status = useQuery({
    queryKey: updateKey,
    queryFn: async () => {
      // A status carries its own `error` (the last install's, state 'error');
      // only an answer without a state is the call itself failing.
      const r = await read<UpdateStatus & { error?: string }>('flintstone.update', 'status');
      if (!r || typeof r.state !== 'string') throw new Error(r?.error ?? 'no update status');
      return r as UpdateStatus;
    },
    refetchInterval: (q) => (updating(q.state.data?.state) || started ? 1_000 : false),
    retry: false,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: updateKey });
  const state = status.data?.state;
  // Starting ends once the router reports it (or fails), or after a minute.
  const starting = !!started && !updating(state) && state !== 'error' && Date.now() - started < 60_000;
  return {
    status,
    starting,
    check: async () => {
      check(await call<LatestBuild & { error?: string }>('flintstone.update', 'check', {}, { timeoutMs: 30_000 }));
      await refresh();
    },
    /** fresh: erase everything instead of keeping settings. */
    install: async (fresh = false) => {
      check(await call<{ error?: string }>('flintstone.update', 'install', { fresh }));
      setStarted(Date.now());
      await refresh();
    },
  };
}
