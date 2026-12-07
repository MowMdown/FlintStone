import { describe, expect, it } from 'vitest';
import type { Neighbor } from './rf';
import { bestZigbeeChannels, recommendZigbee, zigbeeMhz, zigbeeOccupancy } from './zigbee';

const wifi = (channel: number, signal = -50): Neighbor => ({
  bssid: '02:00:00:00:00:00',
  band: '2g',
  channel,
  mhz: 2407 + 5 * channel,
  width: 20,
  center: 2407 + 5 * channel,
  signal,
  security: 'WPA2',
  mesh: false,
  radio: 'phy1-ap0',
});

describe('zigbee channels', () => {
  it('maps channel 11 to 2405 MHz and 26 to 2480 MHz', () => {
    expect(zigbeeMhz(11)).toBe(2405);
    expect(zigbeeMhz(26)).toBe(2480);
  });

  it('puts a WiFi 1/6/11 network over the Zigbee channels it covers, not 15/20/25/26', () => {
    const slots = zigbeeOccupancy([wifi(1), wifi(6), wifi(11)]);
    const busy = slots.filter((s) => s.wifiCount > 0).map((s) => s.channel);
    expect(busy).toEqual([11, 12, 13, 14, 16, 17, 18, 19, 21, 22, 23, 24]);
    for (const c of [15, 20, 25, 26]) expect(slots.find((s) => s.channel === c)!.wifiCount).toBe(0);
  });

  it('ignores 5 GHz networks and weighs by signal', () => {
    const five: Neighbor = { ...wifi(1), band: '5g', mhz: 5180, center: 5180 };
    expect(zigbeeOccupancy([five]).every((s) => s.wifiCount === 0)).toBe(true);
    const loud = zigbeeOccupancy([wifi(6, -45)]).find((s) => s.channel === 17)!;
    const quiet = zigbeeOccupancy([wifi(6, -90)]).find((s) => s.channel === 17)!;
    expect(loud.wifiLoad).toBeGreaterThan(quiet.wifiLoad);
  });

  it('takes the peak energy and counts PANs per channel', () => {
    const s = zigbeeOccupancy([], [{ channel: 15, dbm: -80 }, { channel: 15, dbm: -62 }], [{ channel: 15, panId: 0x1a62 }]);
    expect(s.find((x) => x.channel === 15)).toMatchObject({ energy: -62, pans: 1 });
    expect(s.find((x) => x.channel === 20)).toMatchObject({ energy: undefined, pans: 0 });
  });
});

describe('recommendZigbee', () => {
  const slots = zigbeeOccupancy([wifi(1), wifi(6), wifi(11)]);

  it('moves a network from a WiFi-covered channel to a clear one', () => {
    const r = recommendZigbee(17, slots);
    expect(r?.channel).toBeOneOf([15, 20, 25, 26]);
    expect(r?.reason).toContain('channel 17');
  });

  it('stays quiet when already on a clear channel', () => {
    expect(recommendZigbee(25, slots)).toBeUndefined();
  });

  it('uses measured energy: a clear channel with interference is not recommended', () => {
    const noisy = zigbeeOccupancy([wifi(1), wifi(6), wifi(11)], [15, 20, 25].map((channel) => ({ channel, dbm: -55 })));
    expect(recommendZigbee(17, noisy)?.channel).toBe(26);
  });

  it('lists the best channels for a new network', () => {
    expect(bestZigbeeChannels(slots)).toEqual([15, 20, 25]);
  });
});
