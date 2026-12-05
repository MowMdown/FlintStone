// flintstone.images for component tests; unseeded routers do not have it.

import type { FakeReadHandler, FakeRouter } from '../fakeRouter';
import type { ImagesStatus } from '../../src/api/images';

const states = new WeakMap<FakeRouter, ImagesStatus>();

export function seedImages(r: FakeRouter, s: Partial<ImagesStatus> = {}): void {
  states.set(r, {
    running: { version: '25.12.5', revision: 'r1', flintstone: 'FlintStone test' },
    current: { version: '25.12.5', stored: 1_796_000_000, size: 30_000_000 },
    previous: { version: '25.12.4', stored: 1_790_000_000, size: 30_000_000 },
    pending: null,
    ...s,
  });
}

export const handle: FakeReadHandler = (object, method, _args, router) => {
  if (object !== 'flintstone.images') return undefined;
  const s = states.get(router);
  if (!s) return undefined;
  if (method === 'status') return structuredClone(s);
  if (method === 'confirm') {
    s.pending = null;
    return { result: true };
  }
  if (method === 'rollback') return s.previous ? { result: true } : { error: 'No previous image stored.' };
  if (method === 'store') {
    s.current = { version: s.running.version, stored: Math.floor(Date.now() / 1000), size: 1 };
    return { result: true };
  }
  return undefined;
};
