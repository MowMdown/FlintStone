// flintstone.netboot for component tests; unseeded routers do not have it.

import type { FakeReadHandler, FakeRouter } from '../fakeRouter';
import type { NetbootStatus } from '../../src/api/netboot';

const states = new WeakMap<FakeRouter, NetbootStatus>();

export function seedNetboot(r: FakeRouter, files = ['netboot.xyz.kpxe', 'netboot.xyz.efi', 'netboot.xyz-arm64.efi']): void {
  states.set(r, { dir: '/usr/share/flintstone/netboot', files });
}

export const handle: FakeReadHandler = (object, method, _args, router) => {
  if (object !== 'flintstone.netboot' || method !== 'status') return undefined;
  const s = states.get(router);
  return s ? structuredClone(s) : undefined;
};
