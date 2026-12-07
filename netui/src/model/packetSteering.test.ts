import { describe, expect, it } from 'vitest';
import type { UciConfig, UciGet } from '../api/types';
import wrxNetwork from '../../test/fixtures/ubus/dl-wrx36/plain/uci.get.network.json';
import { packetSteeringOps, readPacketSteering } from './packetSteering';

const net = (): UciConfig => structuredClone((wrxNetwork as UciGet).values) as UciConfig;
const globals = (cfg: UciConfig) => Object.values(cfg).find((s) => s['.type'] === 'globals')!;

describe('packet steering', () => {
  it('reads each mode; unset is On', () => {
    const cfg = net();
    const g = globals(cfg);
    delete g.packet_steering;
    expect(readPacketSteering(cfg)).toBe('on');
    g.packet_steering = '0';
    expect(readPacketSteering(cfg)).toBe('off');
    g.packet_steering = '1';
    expect(readPacketSteering(cfg)).toBe('on');
    g.packet_steering = '2';
    expect(readPacketSteering(cfg)).toBe('all');
  });

  it('writes netifd values, and nothing when unchanged', () => {
    const cfg = net();
    const g = globals(cfg);
    g.packet_steering = '1';
    expect(packetSteeringOps(cfg, 'on')).toEqual([]);
    expect(packetSteeringOps(cfg, 'all')).toEqual([
      { op: 'set', config: 'network', section: g['.name'], values: { packet_steering: '2' } },
    ]);
    expect(packetSteeringOps(cfg, 'off')).toEqual([
      { op: 'set', config: 'network', section: g['.name'], values: { packet_steering: '0' } },
    ]);
    delete g.packet_steering;
    expect(packetSteeringOps(cfg, 'on')).toEqual([]);
  });

  it('does nothing without a globals section', () => {
    const cfg = net();
    delete cfg[globals(cfg)['.name']];
    expect(packetSteeringOps(cfg, 'all')).toEqual([]);
  });
});
