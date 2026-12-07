// FlintStone: the screen shown while a firmware update runs: download (with
// progress), check, install, restart. The router reports the first steps
// (flintstone.update status); once it stops answering, it is writing the new
// firmware and restarting, and this page waits for it to come back.

import { useEffect, useState } from 'preact/hooks';
import type { UpdateStatus } from '../../api/fsUpdate';
import { Button, Meter, Spinner } from '../../components/ui';
import type { RebootPhase } from './reboot';

export type UpdateStep = 'download' | 'verify' | 'install' | 'restart' | 'back';

const STEPS: { key: Exclude<UpdateStep, 'back'>; label: string }[] = [
  { key: 'download', label: 'Download' },
  { key: 'verify', label: 'Check' },
  { key: 'install', label: 'Install' },
  { key: 'restart', label: 'Restart' },
];

/** Where the update is, from the router's state and, once it went quiet, the restart wait. */
export function updateStep(state: UpdateStatus['state'] | undefined, phase: RebootPhase | null): UpdateStep {
  if (phase === 'starting' || phase === 'checking') return 'restart';
  if (phase === 'stopping' || state === 'installing') return 'install';
  if (state === 'verifying') return 'verify';
  return 'download';
}

/** Typical seconds for the steps the router cannot report on (it is not answering then). */
const TYPICAL_S = { install: 90, restart: 90 };

/** Estimated share done of a step, from the time spent in it: held at 95% until the router is back. */
export function estimated(step: 'install' | 'restart', seconds: number): number {
  return Math.min(0.95, seconds / TYPICAL_S[step]);
}

const mb = (n: number) => `${(n / 1e6).toFixed(0)} MB`;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function UpdateScreen({
  step,
  downloaded,
  size,
  build,
  timedOut,
  manual,
}: {
  step: UpdateStep;
  downloaded?: number;
  size?: number;
  build?: string;
  timedOut?: boolean;
  /** An image uploaded by hand: its first step is the upload, done before this screen. */
  manual?: boolean;
}) {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, []);
  // When the current step started, for the estimated bars.
  const [stepStart, setStepStart] = useState(start);
  useEffect(() => setStepStart(Date.now()), [step]);
  const at = STEPS.findIndex((s) => s.key === step);
  const elapsed = Math.floor((now - start) / 1_000);
  const inStep = Math.max(0, (now - stepStart) / 1_000);

  const detail: Record<Exclude<UpdateStep, 'back'>, string> = {
    download: size ? `${mb(downloaded ?? 0)} of ${mb(size)}` : 'Downloading from GitHub…',
    verify: 'Checking that the download is complete and made for this router.',
    install: 'Writing the new firmware. The internet and WiFi drop now; do not unplug the router.',
    restart: 'Starting the new firmware. This page reconnects when it is back.',
  };

  return (
    <div role="alertdialog" aria-label="Updating" class="fixed inset-0 z-50 flex items-center justify-center bg-bg/95 p-4">
      <div class="w-full max-w-md space-y-5">
        <div class="text-center">
          <h2 class="text-lg font-semibold">{timedOut ? 'The router has not come back' : 'Updating FlintStone'}</h2>
          {build && !timedOut && <p class="text-sm text-muted">{build}</p>}
        </div>
        <ol class="space-y-3" aria-label="Update steps">
          {STEPS.map((s, i) => {
            const done = i < at;
            const current = i === at;
            return (
              <li key={s.key} class="flex gap-3" aria-current={current ? 'step' : undefined}>
                <span
                  class={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs ${
                    done ? 'bg-ok text-white' : current ? 'bg-accent text-white' : 'bg-subtle text-muted'
                  }`}
                >
                  {done ? '✓' : current && !timedOut ? <Spinner class="size-3.5" /> : i + 1}
                </span>
                <div class="min-w-0 flex-1">
                  <div class={current ? 'font-medium' : done ? '' : 'text-muted'}>
                    {manual && s.key === 'download' ? 'Upload' : s.label}
                  </div>
                  {current && !timedOut && (
                    <div class="space-y-1.5 pt-1">
                      <p class="text-sm text-muted">{detail[s.key]}</p>
                      {s.key === 'download' && size ? <Meter value={(downloaded ?? 0) / size} /> : null}
                      {(s.key === 'install' || s.key === 'restart') && <Meter value={estimated(s.key, inStep)} />}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        {timedOut ? (
          <div class="space-y-3 text-center">
            <p class="text-muted">
              It has been ten minutes. Check the router’s power, then reload this page. If the new firmware does not start,
              the router goes back to the previous one by itself.
            </p>
            <Button variant="primary" onClick={() => location.reload()}>
              Reload
            </Button>
          </div>
        ) : (
          <p class="text-center text-xs text-muted">
            {clock(elapsed)} · usually 3 to 5 minutes in all
          </p>
        )}
      </div>
    </div>
  );
}
