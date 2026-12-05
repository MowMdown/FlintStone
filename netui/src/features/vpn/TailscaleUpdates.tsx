// FlintStone: Tailscale's own updater, in the Tailscale card.

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'preact/hooks';
import type { TailscaleStatus } from '../../api/types';
import { getSession } from '../../api/ubus';
import { tailscaleAutoUpdate, tailscaleKeys, tailscaleUpdate } from '../../api/tailscale';
import { readTailscaleUpdates } from '../../model/tailscaleUpdates';
import { Banner, Button, Spinner, ToggleRow } from '../../components/ui';

export function TailscaleUpdates({ data }: { data: TailscaleStatus | undefined }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const u = readTailscaleUpdates(data);
  if (!u) return null;
  const admin = !getSession()?.readOnly;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      await qc.invalidateQueries({ queryKey: tailscaleKeys.status });
    }
  };

  return (
    <div class="mt-4 space-y-2 border-t border-line pt-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="text-sm font-medium">Updates</p>
          <p class="text-xs text-muted">
            Version {u.version ?? '—'}
            {u.latest ? ` · ${u.latest} available` : ''}
          </p>
        </div>
        {u.updating ? (
          <span class="inline-flex items-center gap-2 text-xs text-muted">
            <Spinner /> Updating… Tailscale restarts when done.
          </span>
        ) : (
          admin && (
            <Button disabled={busy} onClick={() => void run(tailscaleUpdate)}>
              {u.latest ? `Update to ${u.latest}` : 'Check and Update'}
            </Button>
          )
        )}
      </div>
      <ToggleRow
        label="Update automatically"
        hint="Tailscale installs its own updates, separately from the firmware. Firmware upgrades keep the updated version."
        checked={u.auto}
        disabled={!admin || busy}
        onChange={(on) => void run(() => tailscaleAutoUpdate(on))}
      />
      {!u.updating && u.lastLine && <p class="text-xs text-muted">Last update: {u.lastLine}</p>}
      {error && (
        <Banner tone="bad" role="alert">
          {error}
        </Banner>
      )}
    </div>
  );
}
