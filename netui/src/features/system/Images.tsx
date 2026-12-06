// FlintStone: the OS image installed and the one before it, rollback, and
// keeping a new version after an upgrade (it rolls back by itself otherwise).

import { useEffect, useState } from 'preact/hooks';
import { uploadImage } from '../../api/firmware';
import { useImages, type StoredImage } from '../../api/images';
import { getSession } from '../../api/ubus';
import { Modal } from '../../components/overlay';
import { Banner, Button, Card, Detail } from '../../components/ui';
import { BusyOverlay } from './BusyOverlay';
import { rebootDeps, waitForRestart } from './reboot';

/** Flashing plus first boot takes longer than a reboot. */
const FLASH_WAIT_MS = 8 * 60_000;

function describe(i: StoredImage | null): string {
  if (!i) return 'None yet';
  const when = i.stored ? new Date(i.stored * 1000).toLocaleDateString() : undefined;
  return [i.version && i.version !== 'unknown' ? `OpenWrt ${i.version}` : 'Image', when && `stored ${when}`].filter(Boolean).join(', ');
}

export function ImagesCard() {
  const { status, rollback, store } = useImages();
  const [asking, setAsking] = useState(false);
  const [flashing, setFlashing] = useState<null | 'waiting' | 'timeout'>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const s = status.data;
  if (!s) return null;
  const admin = !getSession()?.readOnly;

  const doRollback = async () => {
    setBusy(true);
    setError(null);
    try {
      await rollback();
      setAsking(false);
      setFlashing('waiting');
      const r = await waitForRestart(rebootDeps, () => {}, FLASH_WAIT_MS);
      if (r === 'timeout') setFlashing('timeout');
      else location.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const doStore = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const c = await uploadImage(file);
      if (!c.valid || !c.deviceMatch) throw new Error('This is not a firmware image for this router.');
      await store();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="OS images"
      actions={
        admin &&
        s.previous && (
          <Button onClick={() => setAsking(true)} disabled={busy}>
            Roll back
          </Button>
        )
      }
    >
      <Detail
        rows={[
          // The FlintStone release name already includes the OpenWrt version.
          ['Running', s.running.flintstone || (s.running.version ? `OpenWrt ${s.running.version}` : '—')],
          ['Installed image', describe(s.current)],
          ['Previous image', describe(s.previous)],
        ]}
      />
      <p class="pt-2 text-xs text-muted">
        Every firmware upgrade keeps the image it replaces, so you can go back to it with your settings. After an upgrade,
        click Keep within 15 minutes or it rolls back by itself.
      </p>
      {admin && !s.current && (
        <div class="space-y-2 pt-3">
          <p class="text-xs text-muted">
            The image this router runs is not stored yet (it was installed before FlintStone kept images). Store the same file
            you installed to be able to roll back to it after the next upgrade.
          </p>
          <label class="inline-flex cursor-pointer items-center gap-2 text-sm text-accent hover:underline">
            <input type="file" accept=".bin,.img" class="sr-only" disabled={busy} onChange={(e) => void doStore(e.currentTarget.files?.[0])} />
            {busy ? 'Storing…' : 'Store the installed image…'}
          </label>
        </div>
      )}
      {error && !asking && (
        <div class="pt-3">
          <Banner tone="bad">{error}</Banner>
        </div>
      )}
      {asking && (
        <Modal
          title="Roll back?"
          onClose={() => setAsking(false)}
          locked={busy}
          footer={
            <>
              <Button onClick={() => setAsking(false)} disabled={busy}>
                Cancel
              </Button>
              <Button variant="danger" onClick={() => void doRollback()} disabled={busy}>
                Roll back
              </Button>
            </>
          }
        >
          <div class="space-y-3 text-sm">
            <p>
              The router installs the previous image ({describe(s.previous)}) and keeps your settings. It is offline for about three
              minutes.
            </p>
            <p class="text-muted">The image running now is kept as the previous one, so you can come back to it the same way.</p>
            {error && <Banner tone="bad">{error}</Banner>}
          </div>
        </Modal>
      )}
      {s?.packages && (s.packages.waiting.length > 0 || s.packages.failed.length > 0) && (
        <div class="mt-3">
          {s.packages.waiting.length > 0 ? (
            <Banner tone="accent" role="status">
              Putting back packages added before the upgrade: {s.packages.waiting.join(', ')}.{' '}
              {s.packages.running ? 'Installing…' : 'Waits for the internet.'}
            </Banner>
          ) : (
            <Banner tone="warn" role="status">
              Could not put back after the upgrade: {s.packages.failed.join(', ')}. Install them again from Add-ons or
              with apk.
            </Banner>
          )}
        </div>
      )}
      {flashing && (
        <BusyOverlay label="Rolling back" title="Rolling back…" timedOut={flashing === 'timeout'}>
          {flashing === 'timeout'
            ? 'The router has not come back yet. Give it another minute, then reload this page.'
            : 'Installing the previous image. This page reconnects when the router is back.'}
        </BusyOverlay>
      )}
    </Card>
  );
}

/** Across the top after an upgrade, until Keep. */
export function UpgradeBanner() {
  const { status, confirm, rollback } = useImages();
  const [since, setSince] = useState(Date.now());
  const [, tick] = useState(0);
  const [busy, setBusy] = useState(false);
  const pending = status.data?.pending;
  useEffect(() => setSince(Date.now()), [status.dataUpdatedAt]);
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => tick((n) => n + 1), 10_000);
    return () => clearInterval(t);
  }, [pending]);
  if (!pending || getSession()?.readOnly) return null;
  const left =
    pending.seconds_left == null ? null : Math.max(0, Math.ceil((pending.seconds_left - (Date.now() - since) / 1000) / 60));
  const run = (f: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await f();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="status" class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-accent-soft px-5 py-1.5 text-xs">
      <span class="min-w-0 flex-1">
        New firmware installed. Keep it?{left != null && ` Otherwise the router goes back to the previous version in ${left} min.`}
      </span>
      <button type="button" class="text-muted hover:underline" disabled={busy} onClick={run(rollback)}>
        Roll back now
      </button>
      <button type="button" class="font-medium text-accent hover:underline" disabled={busy} onClick={run(confirm)}>
        Keep
      </button>
    </div>
  );
}
