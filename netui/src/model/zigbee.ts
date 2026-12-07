import { signalWeight, type Neighbor } from './rf';

// Zigbee (IEEE 802.15.4, 2.4 GHz) channel analysis, in the style of the WiFi
// one in rf.ts. Two sources: the router's own `iwinfo scan` (which WiFi
// networks sit on top of each Zigbee channel; no extra hardware) and, when a
// sniffer dongle is attached, its energy-detect scan and the PANs it heard.

export const ZIGBEE_CHANNELS = Array.from({ length: 16 }, (_, i) => 11 + i);

/** Channels that fall between WiFi 1, 6 and 11 (and 20 MHz of margin): the usual Zigbee picks. */
export const ZIGBEE_CLEAR_OF_WIFI = [15, 20, 25, 26];

/** Zigbee channels are 5 MHz apart from 2405 (channel 11) and 2 MHz wide. */
export const zigbeeMhz = (channel: number) => 2405 + 5 * (channel - 11);
const WIDTH = 2;

/** Energy-detect result for one channel, as the sniffer's scan reports it. */
export interface EnergySample {
  channel: number;
  /** Strongest reading during the scan, dBm. */
  dbm: number;
}

/** A Zigbee network heard on a channel (beacon from an active scan). */
export interface ZigbeePan {
  channel: number;
  panId: number;
  extendedPanId?: string;
  /** Beacon signal, dBm. */
  rssi?: number;
}

export interface ZigbeeSlot {
  channel: number;
  mhz: number;
  /** WiFi networks overlapping this Zigbee channel. */
  wifiCount: number;
  /** Same, weighted by signal (as in rf.ts). */
  wifiLoad: number;
  /** Peak energy on the channel, dBm, when a scan ran. */
  energy?: number;
  /** Other Zigbee networks seen here. */
  pans: number;
}

/** 0 at -95 dBm (noise floor) up to 1 at -50 dBm or louder. */
export const energyWeight = (dbm: number) => Math.min(1, Math.max(0, (dbm + 95) / 45));

/**
 * Per Zigbee channel: WiFi neighbors on 2.4 GHz whose spectrum covers it,
 * the dongle's energy reading and the other Zigbee networks heard there.
 */
export function zigbeeOccupancy(neighbors: Neighbor[], energy: EnergySample[] = [], pans: ZigbeePan[] = []): ZigbeeSlot[] {
  const wifi = neighbors.filter((n) => n.band === '2g');
  return ZIGBEE_CHANNELS.map((channel) => {
    const mhz = zigbeeMhz(channel);
    let wifiCount = 0;
    let wifiLoad = 0;
    for (const n of wifi) {
      if (Math.min(mhz + WIDTH / 2, n.center + n.width / 2) - Math.max(mhz - WIDTH / 2, n.center - n.width / 2) <= 0) continue;
      wifiCount++;
      wifiLoad += signalWeight(n.signal);
    }
    const peak = energy.filter((e) => e.channel === channel).map((e) => e.dbm);
    return {
      channel,
      mhz,
      wifiCount,
      wifiLoad,
      energy: peak.length ? Math.max(...peak) : undefined,
      pans: pans.filter((p) => p.channel === channel).length,
    };
  });
}

/** Lower is better. Measured energy counts double: it includes everything, not just WiFi. */
export function zigbeeScore(s: ZigbeeSlot): number {
  return s.wifiLoad + (s.energy == null ? 0 : 2 * energyWeight(s.energy)) + 0.5 * s.pans;
}

export interface ZigbeeRecommendation {
  channel: number;
  reason: string;
}

/**
 * A clearly quieter channel than the current one, if any. Same bar as the
 * WiFi advice: a real improvement or no suggestion, since moving a Zigbee
 * network means every device has to follow. Ties go to 15/20/25/26.
 */
export function recommendZigbee(current: number, slots: ZigbeeSlot[]): ZigbeeRecommendation | undefined {
  const cur = slots.find((s) => s.channel === current);
  if (!cur) return undefined;
  const now = zigbeeScore(cur);
  const rank = (s: ZigbeeSlot) => zigbeeScore(s) + (ZIGBEE_CLEAR_OF_WIFI.includes(s.channel) ? 0 : 0.01);
  const best = slots
    .filter((s) => s.channel !== current && now - zigbeeScore(s) >= 1 && zigbeeScore(s) <= now * 0.6)
    .sort((a, b) => rank(a) - rank(b))[0];
  if (!best) return undefined;
  const n = (c: number) => `${c} WiFi network${c === 1 ? '' : 's'}`;
  return {
    channel: best.channel,
    reason: `Channel ${best.channel} overlaps ${n(best.wifiCount)}, against ${n(cur.wifiCount)} on channel ${current}.`,
  };
}

/** The quietest channels to pick for a new network, best first (no current channel to compare with). */
export function bestZigbeeChannels(slots: ZigbeeSlot[], count = 3): number[] {
  return [...slots]
    .sort((a, b) => zigbeeScore(a) - zigbeeScore(b) || a.channel - b.channel)
    .slice(0, count)
    .map((s) => s.channel);
}
