// FlintStone: Tailscale updates itself with its own updater (`tailscale
// update`), separately from the firmware; the binaries live in /opt/tailscale.

import type { TailscaleStatus } from '../api/types';

export interface TailscaleUpdates {
  /** Running version, e.g. "1.80.2". */
  version?: string;
  /** Newer version, when update checks found one. */
  latest?: string;
  auto: boolean;
  updating: boolean;
  /** Last line the updater printed. */
  lastLine?: string;
}

const short = (v: string | undefined) => v?.split('-')[0] || undefined;

export function readTailscaleUpdates(r: TailscaleStatus | undefined): TailscaleUpdates | undefined {
  if (!r?.installed || !r.status) return undefined;
  const cv = r.status.ClientVersion;
  const latest = cv && cv.RunningLatest === false ? short(cv.LatestVersion) : undefined;
  return {
    version: short(r.status.Version),
    latest,
    auto: r.prefs?.AutoUpdate?.Apply === true,
    updating: !!r.updating,
    lastLine: r.update_log?.split('\n').filter(Boolean).pop(),
  };
}
