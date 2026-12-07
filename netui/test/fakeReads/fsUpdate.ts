// flintstone.update for component tests; unseeded routers do not have it.

import type { FakeReadHandler, FakeRouter } from '../fakeRouter';
import type { LatestBuild, UpdateStatus } from '../../src/api/fsUpdate';

interface State {
  status: UpdateStatus;
  /** What check finds. */
  next: LatestBuild;
  /** Install was called: the next status read flips to downloading. */
  starting?: boolean;
}

const states = new WeakMap<FakeRouter, State>();

export function seedUpdate(r: FakeRouter, s: Partial<UpdateStatus> = {}, next: Partial<LatestBuild> = {}): void {
  states.set(r, {
    status: { tag: 'flint2-25.12.6-20261205-120000', target: 'flint2', repo: 'me/FlintStone', lan: '10.0.0.1', latest: null, state: 'idle', error: null, ...s },
    next: { tag: 'flint2-25.12.6-20261206-080000', name: 'FlintStone flint2', image: 'x-sysupgrade.bin', size: 31_000_000, newer: true, checked: 1_796_500_000, ...next },
  });
}

export const handle: FakeReadHandler = (object, method, _args, router) => {
  if (object !== 'flintstone.update') return undefined;
  const s = states.get(router);
  if (!s) return undefined;
  if (method === 'status') {
    // Like the router: the install runs in the background, so the first status
    // after it can still read idle.
    const r = structuredClone(s.status);
    if (s.starting) {
      s.starting = false;
      s.status.state = 'downloading';
    }
    return r;
  }
  if (method === 'check') {
    s.status.latest = structuredClone(s.next);
    return structuredClone(s.next);
  }
  if (method === 'install') {
    if (!s.status.latest?.newer) return { error: 'no newer build to install' };
    s.starting = true;
    return { result: true };
  }
  if (method === 'flash') {
    s.status.state = 'installing';
    return { result: true };
  }
  return undefined;
};
