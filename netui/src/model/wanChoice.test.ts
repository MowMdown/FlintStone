import { describe, expect, it } from 'vitest';
import { wrxFixtures } from '../../test/fixtures';
import { FakeRouter, stageOn } from '../../test/fakeRouter';
import type { UciConfig, UciGet } from '../api/types';
import { sectionsOfType } from '../api/uci';
import mwan3Recorded from '../../test/fixtures/ubus/bench-v2/gateway.uci.get.mwan3.json';
import type { Client } from './clients';
import { removeMultiWanOps } from './multiwan';
import { assignedDevices, readWanChoice, ruleName, validateWanChoice, wanChoiceOps, wanRuleStale } from './wanChoice';

const mwan3 = () => structuredClone((mwan3Recorded as UciGet).values);
const dhcp = () => wrxFixtures('plain').uci.dhcp();

const tv: Client = { mac: 'aa:bb:cc:00:11:22', ip: '192.168.1.50', randomMac: false };
const pc: Client = { mac: 'aa:bb:cc:00:11:33', ip: '192.168.1.60', randomMac: false, reservation: { section: 'pc_host', ip: '192.168.1.61', name: 'pc' } };

function apply(cfg: { mwan3: UciConfig; dhcp: UciConfig }, ops: Parameters<typeof stageOn>[1]) {
  const r = new FakeRouter({ mwan3: cfg.mwan3, dhcp: cfg.dhcp });
  stageOn(r, ops);
  return { mwan3: r.current('mwan3')!, dhcp: r.current('dhcp')! };
}

const ruleOrder = (m: UciConfig) => sectionsOfType(m, 'rule').map((r) => r['.name']);

describe('per-device WAN (multi-WAN)', () => {
  it('pins a device to WAN2 with failover, ahead of the stock rules, and reserves its address', () => {
    const start = { mwan3: mwan3(), dhcp: dhcp() };
    const next = apply(start, wanChoiceOps('wan2', tv, start.mwan3, start.dhcp));
    expect(next.mwan3[ruleName(tv.mac)]).toMatchObject({ '.type': 'rule', src_ip: '192.168.1.50', family: 'ipv4', proto: 'all', use_policy: 'wanb_wan' });
    expect(ruleOrder(next.mwan3)).toEqual([ruleName(tv.mac), 'https', 'default_rule_v4', 'default_rule_v6']);
    expect(next.mwan3.https).toMatchObject({ sticky: '1', dest_port: '443', proto: 'tcp', use_policy: 'balanced' });
    const host = sectionsOfType(next.dhcp, 'host').find((h) => (h.mac as string[] | undefined)?.includes('AA:BB:CC:00:11:22'));
    expect(host).toMatchObject({ ip: '192.168.1.50' });
    expect(readWanChoice(next.mwan3, tv.mac)).toEqual({ choice: 'wan2', ip: '192.168.1.50' });
  });

  it('keeps later devices ahead of the stock rules too, and uses an existing reservation', () => {
    const start = { mwan3: mwan3(), dhcp: dhcp() };
    const one = apply(start, wanChoiceOps('wan2_only', tv, start.mwan3, start.dhcp));
    const two = apply(one, wanChoiceOps('wan1_only', pc, one.mwan3, one.dhcp));
    expect(ruleOrder(two.mwan3)).toEqual([ruleName(tv.mac), ruleName(pc.mac), 'https', 'default_rule_v4', 'default_rule_v6']);
    expect(two.mwan3[ruleName(pc.mac)]).toMatchObject({ src_ip: '192.168.1.61', use_policy: 'wan_only' });
    expect(assignedDevices(two.mwan3).map((d) => [d.mac, d.choice])).toEqual([
      [tv.mac, 'wan2_only'],
      [pc.mac, 'wan1_only'],
    ]);
  });

  it('changes a device’s choice in place, and back to automatic removes its rule only', () => {
    const start = { mwan3: mwan3(), dhcp: dhcp() };
    const one = apply(start, wanChoiceOps('wan2', tv, start.mwan3, start.dhcp));
    const ops = wanChoiceOps('wan1', tv, one.mwan3, one.dhcp);
    expect(ops.some((o) => o.op === 'delete')).toBe(false);
    const two = apply(one, ops);
    expect(two.mwan3[ruleName(tv.mac)]!.use_policy).toBe('wan_wanb');
    const auto = apply(two, wanChoiceOps('auto', tv, two.mwan3, two.dhcp));
    expect(auto.mwan3[ruleName(tv.mac)]).toBeUndefined();
    expect(ruleOrder(auto.mwan3)).toEqual(['https', 'default_rule_v4', 'default_rule_v6']);
  });

  it('needs an address, and notices one that changed', () => {
    expect(validateWanChoice('wan2', { mac: tv.mac, randomMac: false })).toMatch(/no IPv4 address/);
    expect(validateWanChoice('auto', { mac: tv.mac, randomMac: false })).toBeNull();
    expect(wanRuleStale({ choice: 'wan2', ip: '192.168.1.50' }, { ...tv, reservation: { section: 'x', ip: '192.168.1.70' } })).toBe(true);
    expect(wanRuleStale({ choice: 'wan2', ip: '192.168.1.50' }, tv)).toBe(false);
  });

  it('puts every device back on automatic when WAN2 is removed', () => {
    const start = { mwan3: mwan3(), dhcp: dhcp() };
    const one = apply(start, wanChoiceOps('wan2_only', tv, start.mwan3, start.dhcp));
    const ops = removeMultiWanOps({ network: wrxFixtures('plain').uci.network(), firewall: wrxFixtures('plain').uci.firewall(), mwan3: one.mwan3, sw: { ports: [] } as never });
    expect(ops).toContainEqual({ op: 'delete', config: 'mwan3', section: ruleName(tv.mac) });
  });
});
