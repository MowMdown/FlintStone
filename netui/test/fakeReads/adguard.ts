// flintstone.adguard for component tests; unseeded routers do not have it.

import type { FakeReadHandler, FakeRouter } from '../fakeRouter';
import type { AdGuardStatus } from '../../src/api/adguard';

const states = new WeakMap<FakeRouter, AdGuardStatus>();

export function seedAdGuard(r: FakeRouter, s: Partial<AdGuardStatus> = {}): void {
  states.set(r, { installed: true, running: true, config: '/etc/adguardhome.yaml', web_port: 3000, dns_port: 53, ...s });
}

export const handle: FakeReadHandler = (object, method, _args, router) => {
  if (object !== 'flintstone.adguard') return undefined;
  const s = states.get(router);
  if (!s) return undefined;
  if (method === 'status') return structuredClone(s);
  if (method === 'setup' && s.setup) {
    s.setup = { ...s.setup, setting_up: true, router_dns_port: 3053 };
    return { result: true };
  }
  if ((method === 'on' || method === 'off') && s.setup) {
    const on = method === 'on';
    s.setup = { ...s.setup, enabled: on, router_dns_port: on ? 3053 : 53 };
    s.running = on;
    return { result: true };
  }
  if (method === 'revert' && s.setup) {
    s.setup = { ...s.setup, setting_up: false, router_dns_port: 53 };
    return { result: true };
  }
  return undefined;
};
