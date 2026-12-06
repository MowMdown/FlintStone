import { describe, expect, it } from 'vitest';
import type { UciConfig, UciGet } from '../api/types';
import wrxFirewall from '../../test/fixtures/ubus/dl-wrx36/plain/uci.get.firewall.json';
import { hardwareBypasses, offloadOps, readOffload } from './offload';

const fw = (): UciConfig => structuredClone((wrxFirewall as UciGet).values) as UciConfig;
const defaults = (cfg: UciConfig) => Object.values(cfg).find((s) => s['.type'] === 'defaults')!;

describe('offload', () => {
  it('reads each mode', () => {
    const cfg = fw();
    const d = defaults(cfg);
    delete d.flow_offloading;
    delete d.flow_offloading_hw;
    expect(readOffload(cfg)).toBe('off');
    d.flow_offloading_hw = '1';
    expect(readOffload(cfg)).toBe('off');
    d.flow_offloading = '1';
    expect(readOffload(cfg)).toBe('hardware');
    d.flow_offloading_hw = '0';
    expect(readOffload(cfg)).toBe('software');
  });

  it('sets and unsets options', () => {
    const cfg = fw();
    const d = defaults(cfg);
    delete d.flow_offloading;
    delete d.flow_offloading_hw;
    expect(offloadOps(cfg, 'off')).toEqual([]);
    expect(offloadOps(cfg, 'hardware')).toEqual([
      { op: 'set', config: 'firewall', section: d['.name'], values: { flow_offloading: '1', flow_offloading_hw: '1' } },
    ]);
    Object.assign(d, { flow_offloading: '1', flow_offloading_hw: '1' });
    expect(offloadOps(cfg, 'software')).toEqual([
      { op: 'unset', config: 'firewall', section: d['.name'], options: ['flow_offloading_hw'] },
    ]);
    expect(offloadOps(cfg, 'off')).toEqual([
      { op: 'unset', config: 'firewall', section: d['.name'], options: ['flow_offloading', 'flow_offloading_hw'] },
    ]);
  });

  it('lists what hardware offloading skips', () => {
    const qosify = { wan: { '.anonymous': false, '.index': 0, '.name': 'wan', '.type': 'interface', disabled: '0' } } as UciConfig;
    expect(hardwareBypasses(fw())).toEqual([]);
    expect(hardwareBypasses(fw(), undefined, qosify)).toEqual(['Smart Queues']);
  });
});
