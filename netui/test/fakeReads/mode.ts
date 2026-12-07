// flintstone.mode (FlintStone's router/access point/hotel switch) for component
// tests. Unseeded routers do not have it, like plain netui.

import type { FakeReadHandler, FakeRouter } from '../fakeRouter';
import type { ModeStatus } from '../../src/api/mode';

const states = new WeakMap<FakeRouter, ModeStatus>();

export function seedMode(r: FakeRouter, s: Partial<ModeStatus> = {}): void {
  states.set(r, { mode: 'router', pending: null, now: Math.floor(Date.now() / 1000), router_ip: null, ...s });
}

export const handle: FakeReadHandler = (object, method, args, router) => {
  if (object !== 'flintstone.mode') return undefined;
  const s = states.get(router);
  if (!s) return undefined;
  if (method === 'status') return structuredClone(s);
  if (method === 'set') {
    const mode = args.mode as ModeStatus['mode'];
    s.pending = mode === 'ap' ? s.now + 600 : null;
    s.router_ip = mode === 'ap' ? '192.168.1.1' : null;
    s.hotel = mode === 'hotel' ? { state: 'login', portal: 'http://portal.example/login', since: s.now } : null;
    s.mode = mode;
    return { result: true };
  }
  if (method === 'confirm') {
    s.pending = null;
    return { result: true };
  }
  return undefined;
};
