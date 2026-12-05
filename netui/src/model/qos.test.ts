import { describe, expect, it } from 'vitest';
import { FakeRouter, stageOn } from '../../test/fakeRouter';
import type { UciConfig } from '../api/types';
import { CATEGORY_FILES, qosDraft, qosOps, readQos, toMbps, validateQos } from './qos';

/** qosify's stock /etc/config/qosify (package/network/config/qosify/files/qosify.conf), trimmed. */
function stock(): UciConfig {
  return {
    cfg01: { '.name': 'cfg01', '.type': 'defaults', '.anonymous': true, defaults: ['/etc/qosify/*.conf'], dscp_prio: 'video', dscp_icmp: '+besteffort', dscp_default_udp: 'besteffort', prio_max_avg_pkt_len: '500' },
    besteffort: { '.name': 'besteffort', '.type': 'class', ingress: 'CS0', egress: 'CS0' },
    voice: { '.name': 'voice', '.type': 'class', ingress: 'CS6', egress: 'CS6' },
    wan: { '.name': 'wan', '.type': 'interface', name: 'wan', disabled: '1', bandwidth_up: '100mbit', bandwidth_down: '100mbit', mode: 'diffserv4' },
  } as unknown as UciConfig;
}

function after(cfg: UciConfig, ops: Parameters<typeof stageOn>[1]): UciConfig {
  const r = new FakeRouter({ qosify: cfg });
  stageOn(r, ops);
  return r.current('qosify')!;
}

describe('Smart Queues & Priorities (qosify)', () => {
  it('reads the stock config as off, without categories', () => {
    expect(readQos(stock())).toMatchObject({ enabled: false, down: 100, up: 100, categories: { gaming: false, calls: false } });
  });

  it('turns shaping on with the limits and adds the chosen categories after the stock rules', () => {
    const d = { ...qosDraft(readQos(stock())), enabled: true, down: '900', up: '40', categories: { gaming: true, calls: false } };
    expect(validateQos(d)).toEqual({});
    const next = after(stock(), qosOps(d, stock()));
    expect(next.wan).toMatchObject({ disabled: '0', bandwidth_down: '900mbit', bandwidth_up: '40mbit', mode: 'diffserv4' });
    expect(next.cfg01!.defaults).toEqual(['/etc/qosify/*.conf', CATEGORY_FILES.gaming]);
    expect(readQos(next)).toMatchObject({ enabled: true, down: 900, up: 40, categories: { gaming: true, calls: false } });
  });

  it('removes a category and turns shaping off without touching the rest', () => {
    const on = after(stock(), qosOps({ enabled: true, down: '500', up: '50', categories: { gaming: true, calls: true } }, stock()));
    const off = after(on, qosOps({ enabled: false, down: '500', up: '50', categories: { gaming: false, calls: true } }, on));
    expect(off.cfg01!.defaults).toEqual(['/etc/qosify/*.conf', CATEGORY_FILES.calls]);
    expect(off.wan).toMatchObject({ disabled: '1', bandwidth_down: '500mbit' });
    expect(off.voice).toEqual(stock().voice);
  });

  it('changes nothing when nothing changed', () => {
    const on = after(stock(), qosOps({ enabled: true, down: '500', up: '50', categories: { gaming: true, calls: false } }, stock()));
    expect(qosOps(qosDraft(readQos(on)), on)).toEqual([]);
  });

  it('validates speeds only while on, and reads tc-style rates', () => {
    expect(validateQos({ enabled: true, down: '', up: '10', categories: { gaming: false, calls: false } }).down).toBeTruthy();
    expect(validateQos({ enabled: false, down: '', up: '', categories: { gaming: false, calls: false } })).toEqual({});
    expect(toMbps('1gbit')).toBe(1000);
    expect(toMbps('500kbit')).toBe(0.5);
    expect(toMbps('85mbit')).toBe(85);
    expect(toMbps('junk')).toBe(0);
  });
});
