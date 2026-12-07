import { describe, expect, it } from 'vitest';
import type { UciConfig } from '../api/types';
import { cloneCandidates, hotelOps, readHotel, usableMac, validateHotel, type HotelSettings } from './hotel';

const cfg = (values: Record<string, string>): UciConfig =>
  ({ hotel: { '.anonymous': false, '.index': 0, '.name': 'hotel', '.type': 'hotel', ...values } }) as UciConfig;

const wifi: HotelSettings = { uplink: 'wifi', radio: 'radio1', ssid: 'Hotel Guest', security: 'none', key: '', mac: '', login: true };

describe('hotel', () => {
  it('reads defaults and saved settings', () => {
    expect(readHotel(undefined, ['radio0'])).toEqual({ ...wifi, radio: 'radio0', ssid: '' });
    expect(
      readHotel(cfg({ uplink: 'ethernet', macaddr: 'aa:bb:cc:dd:ee:f0', login: '0', encryption: 'wep' })),
    ).toMatchObject({ uplink: 'ethernet', mac: 'aa:bb:cc:dd:ee:f0', login: false, security: 'none' });
  });

  it('checks MACs the way the script does', () => {
    expect(usableMac('12:34:56:78:9a:bc')).toBe(true);
    expect(usableMac('02-11-22-33-44-55')).toBe(true); // locally administered (a phone's private address) is fine
    expect(usableMac('01:00:5e:00:00:01')).toBe(false); // multicast
    expect(usableMac('00:00:00:00:00:00')).toBe(false);
    expect(usableMac('nope')).toBe(false);
  });

  it('validates', () => {
    expect(validateHotel(wifi)).toEqual({});
    expect(validateHotel({ ...wifi, ssid: ' ', security: 'psk2', key: 'short', mac: '01:00:5e:00:00:01' })).toEqual({
      ssid: expect.any(String),
      key: expect.any(String),
      mac: expect.any(String),
    });
    expect(validateHotel({ ...wifi, uplink: 'ethernet', ssid: '' })).toEqual({});
  });

  it('creates the section, then writes only changes', () => {
    expect(hotelOps(undefined, { ...wifi, mac: '12-34-56-78-9A-BC' })).toEqual([
      {
        op: 'add',
        config: 'flintstone',
        type: 'hotel',
        name: 'hotel',
        values: { uplink: 'wifi', radio: 'radio1', ssid: 'Hotel Guest', encryption: 'none', macaddr: '12:34:56:78:9a:bc', login: '1' },
      },
    ]);
    const saved = cfg({ uplink: 'wifi', radio: 'radio1', ssid: 'Hotel Guest', encryption: 'psk2', key: 'secret123', login: '1' });
    expect(hotelOps(saved, { ...wifi, security: 'psk2', key: 'secret123' })).toEqual([]);
    expect(hotelOps(saved, { ...wifi, uplink: 'ethernet', login: false })).toEqual([
      { op: 'set', config: 'flintstone', section: 'hotel', values: { uplink: 'ethernet', login: '0' } },
      { op: 'unset', config: 'flintstone', section: 'hotel', options: ['radio', 'ssid', 'encryption', 'key'] },
    ]);
  });

  it('lists devices to clone, by name, once each', () => {
    const leases = [
      { hostname: 'laptop', macaddr: 'AA:BB:CC:00:00:02', ipaddr: '10.0.0.5' },
      { hostname: '', macaddr: 'aa:bb:cc:00:00:04', ipaddr: '10.0.0.6' },
      { hostname: 'laptop', macaddr: 'aa:bb:cc:00:00:02', ipaddr: '10.0.0.5' },
      { hostname: 'bad', macaddr: '01:00:5e:00:00:01', ipaddr: '10.0.0.7' },
    ] as never;
    expect(cloneCandidates(leases)).toEqual([
      { mac: 'aa:bb:cc:00:00:04', name: 'aa:bb:cc:00:00:04', ip: '10.0.0.6' },
      { mac: 'aa:bb:cc:00:00:02', name: 'laptop', ip: '10.0.0.5' },
    ]);
  });
});
