// FlintStone hotel mode: the hotel's WiFi or Ethernet as the internet
// (build/files/usr/libexec/flintstone/hotel). Its settings live in
// /etc/config/flintstone, section `hotel`, kept for the next stay:
//   uplink      wifi | ethernet
//   radio       the wifi-device joining the hotel's WiFi
//   ssid, encryption (StaSecurity), key
//   macaddr     Camouflage: the MAC the hotel sees; unset: the router's own
//   login       '0' turns login mode off (on by default)
// netui saves them, then calls flintstone.mode set { mode: 'hotel' }, which
// switches to hotel mode or applies them again while in it.

import type { DhcpLease, UciConfig } from '../api/types';
import { bool, diffSection, str, type UciOp } from '../api/uci';
import { normalizeMac } from '../lib/mac';
import { needsKey, type StaSecurity } from './multiwan';

export const HOTEL = 'hotel';

export type HotelUplink = 'wifi' | 'ethernet';

export interface HotelSettings {
  uplink: HotelUplink;
  radio: string;
  ssid: string;
  security: StaSecurity;
  key: string;
  /** Empty: the router's own MAC. */
  mac: string;
  login: boolean;
}

const SECURITIES: StaSecurity[] = ['none', 'owe', 'psk2', 'sae', 'sae-mixed'];

export function readHotel(cfg: UciConfig | undefined, radios: string[] = []): HotelSettings {
  const s = cfg?.[HOTEL];
  const enc = str(s?.encryption) as StaSecurity | undefined;
  return {
    uplink: str(s?.uplink) === 'ethernet' ? 'ethernet' : 'wifi',
    radio: str(s?.radio) ?? radios[0] ?? '',
    ssid: str(s?.ssid) ?? '',
    security: enc && SECURITIES.includes(enc) ? enc : 'none',
    key: str(s?.key) ?? '',
    mac: str(s?.macaddr) ?? '',
    login: bool(s?.login, true),
  };
}

/** A MAC the hotel can see: unicast and not all zeros (the script checks the same). */
export function usableMac(mac: string): boolean {
  const n = normalizeMac(mac);
  return !!n && (parseInt(n.slice(0, 2), 16) & 1) === 0 && n !== '00:00:00:00:00:00';
}

export function validateHotel(d: HotelSettings): Partial<Record<keyof HotelSettings, string>> {
  const e: Partial<Record<keyof HotelSettings, string>> = {};
  if (d.uplink === 'wifi') {
    if (!d.radio) e.radio = 'Choose a radio.';
    if (!d.ssid.trim()) e.ssid = 'Choose the hotel’s WiFi network.';
    if (needsKey(d.security) && (d.key.length < 8 || d.key.length > 63)) e.key = 'The password is 8 to 63 characters.';
  }
  if (d.mac && !usableMac(d.mac)) e.mac = 'Not a usable MAC address (like 12:34:56:78:9a:bc).';
  return e;
}

/** Ops that save the settings; the section is created when missing. */
export function hotelOps(cfg: UciConfig | undefined, d: HotelSettings): UciOp[] {
  const wifi = d.uplink === 'wifi';
  const values = {
    uplink: d.uplink,
    radio: wifi ? d.radio : '',
    ssid: wifi ? d.ssid.trim() : '',
    encryption: wifi ? d.security : '',
    key: wifi && needsKey(d.security) ? d.key : '',
    macaddr: d.mac ? normalizeMac(d.mac)! : '',
    login: d.login ? '1' : '0',
  };
  const s = cfg?.[HOTEL];
  if (!s) {
    const set = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));
    return [{ op: 'add', config: 'flintstone', type: 'hotel', name: HOTEL, values: set }];
  }
  return diffSection('flintstone', HOTEL, s, values);
}

export interface CloneCandidate {
  mac: string;
  name: string;
  ip?: string;
}

/** Devices on the router whose MAC hotel mode can take over, by name. */
export function cloneCandidates(leases: DhcpLease[] = []): CloneCandidate[] {
  const seen = new Map<string, CloneCandidate>();
  for (const l of leases) {
    const mac = normalizeMac(l.macaddr ?? '');
    if (!mac || !usableMac(mac) || seen.has(mac)) continue;
    seen.set(mac, { mac, name: l.hostname || mac, ip: l.ipaddr });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
