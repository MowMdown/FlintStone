import { describe, expect, it } from 'vitest';
import { readTailscaleUpdates } from './tailscaleUpdates';

describe('Tailscale updates (FlintStone)', () => {
  it('reads the version, a newer one and the auto-update setting', () => {
    expect(
      readTailscaleUpdates({
        installed: true,
        status: { Version: '1.80.2-t1234-gabc', ClientVersion: { RunningLatest: false, LatestVersion: '1.82.0' } },
        prefs: { AutoUpdate: { Check: true, Apply: true } },
        update_log: 'Updating Tailscale from 1.80.2 to 1.82.0\nSuccess.\n',
      }),
    ).toEqual({ version: '1.80.2', latest: '1.82.0', auto: true, updating: false, lastLine: 'Success.' });
  });

  it('shows no newer version when running the latest or not checking', () => {
    expect(readTailscaleUpdates({ installed: true, status: { Version: '1.82.0', ClientVersion: { RunningLatest: true } } })?.latest).toBeUndefined();
    expect(readTailscaleUpdates({ installed: true, status: { Version: '1.82.0' }, prefs: {} })).toMatchObject({ latest: undefined, auto: false });
  });

  it('has nothing to show without a running daemon', () => {
    expect(readTailscaleUpdates({ installed: false })).toBeUndefined();
    expect(readTailscaleUpdates({ installed: true, status: null })).toBeUndefined();
  });
});
