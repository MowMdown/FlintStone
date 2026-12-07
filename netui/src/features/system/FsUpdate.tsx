// FlintStone: the Firmware card's updates. New builds come from the GitHub
// repository the builder publishes to; installing one keeps settings and
// stores the running image for rollback (System › OS images).

import { useEffect, useState } from 'preact/hooks';
import { updating, useUpdate } from '../../api/fsUpdate';
import { getSession } from '../../api/ubus';
import { Modal } from '../../components/overlay';
import { Banner, Button, Detail } from '../../components/ui';
import { rebootDeps, waitForRestart, type RebootPhase } from './reboot';
import { FreshInstallScreen, KeepSettings } from './KeepSettings';
import { UpdateScreen, updateStep } from './UpdateScreen';

/** Download, flash and first boot. */
const UPDATE_WAIT_MS = 10 * 60_000;

/** "flint2-25.12.6-20261206-080000" -> "Dec 6, 2026, 8:00 AM" (UTC stamp in the tag). */
export function buildTime(tag: string | null | undefined): string | undefined {
  const m = /(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(tag ?? '');
  if (!m) return undefined;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!));
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function FlintStoneFirmware({ release }: { release: string }) {
  const { status, check, install, starting } = useUpdate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [keep, setKeep] = useState(true);
  /** A fresh install was started: the router comes back at another address. */
  const [fresh, setFresh] = useState(false);
  const [flashing, setFlashing] = useState<null | 'waiting' | 'timeout'>(null);
  const [phase, setPhase] = useState<RebootPhase | null>(null);
  // What the screen last showed, so it holds once the router stops answering.
  const [shown, setShown] = useState<{ size?: number; tag?: string | null }>({});
  const u = status.data;
  const admin = !getSession()?.readOnly;

  useEffect(() => {
    if (updating(u?.state)) setShown({ size: u?.latest?.size, tag: u?.latest?.tag });
  }, [u?.state, u?.latest?.size, u?.latest?.tag]);

  // Once the image is checked and flashing starts, wait for the router to come back.
  useEffect(() => {
    if (u?.state !== 'installing' || flashing || fresh) return;
    setFlashing('waiting');
    void waitForRestart(rebootDeps, setPhase, UPDATE_WAIT_MS).then((r) => {
      if (r === 'timeout') setFlashing('timeout');
      else location.reload();
    });
  }, [u?.state, flashing, fresh]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const latest = u?.latest;
  const newer = latest?.newer && latest.tag ? latest : null;
  const downloading = u?.state === 'downloading';

  return (
    <div class="space-y-3">
      <Detail
        rows={[
          ['Running', release],
          ['Build', buildTime(u?.tag) ?? '—'],
          ['Updates from', u?.repo ? <a class="text-accent hover:underline" href={`https://github.com/${u.repo}/releases`} target="_blank" rel="noreferrer">github.com/{u.repo}</a> : 'Not set'],
        ]}
      />
      {u && !u.repo && (
        <p class="text-xs text-muted">
          This build has no update source. Build with PUBLISH_REPO (or UPDATE_REPO) set, install that build once, and
          later builds show up here.
        </p>
      )}
      {u?.repo && (
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-sm">
            {downloading
              ? 'Downloading the update…'
              : newer
                ? `New build: ${buildTime(newer.tag) ?? newer.tag}${newer.size ? ` (${(newer.size / 1e6).toFixed(0)} MB)` : ''}`
                : latest
                  ? 'This is the newest build.'
                  : 'Not checked yet.'}
            {latest?.checked && !downloading ? (
              <span class="block text-xs text-muted">Checked {new Date(latest.checked * 1000).toLocaleString()}</span>
            ) : null}
          </p>
          {admin && (
            <div class="flex gap-2">
              <Button disabled={busy || downloading} onClick={() => void run(check)}>
                Check for Updates
              </Button>
              {newer && (
                <Button variant="primary" disabled={busy || downloading} onClick={() => (setKeep(true), setAsking(true))}>
                  Install Update
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {(error ?? u?.error) && <Banner tone="bad" role="alert">{error ?? u?.error}</Banner>}
      {asking && newer && (
        <Modal
          title="Install the update?"
          onClose={() => setAsking(false)}
          footer={
            <>
              <Button onClick={() => setAsking(false)}>Cancel</Button>
              <Button
                variant={keep ? 'primary' : 'danger'}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await install(!keep);
                    setFresh(!keep);
                    setAsking(false);
                  })
                }
              >
                {keep ? 'Install and Restart' : 'Erase and Install'}
              </Button>
            </>
          }
        >
          <div class="space-y-2">
            <p>
              The router downloads the build from {buildTime(newer.tag) ?? newer.tag}, checks it, installs it and restarts
              (a few minutes, the internet drops meanwhile).
            </p>
            {keep && (
              <p class="text-muted">
                Settings and added packages are kept. The build running now is kept for rollback, and the update rolls back
                by itself unless you keep it within 15 minutes.
              </p>
            )}
            <KeepSettings keep={keep} onChange={setKeep} />
          </div>
        </Modal>
      )}
      {fresh && u?.state === 'installing' && <FreshInstallScreen />}
      {!(fresh && u?.state === 'installing') && (flashing || starting || updating(u?.state)) && (
        <UpdateScreen
          step={updateStep(flashing ? 'installing' : starting ? 'downloading' : u?.state, phase)}
          downloaded={u?.downloaded}
          size={shown.size ?? u?.latest?.size}
          build={buildTime(shown.tag ?? u?.latest?.tag)}
          timedOut={flashing === 'timeout'}
        />
      )}
    </div>
  );
}
