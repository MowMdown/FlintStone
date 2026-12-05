// FlintStone: Smart Queues & Priorities with qosify (CAKE plus a DSCP
// classifier), which replaces sqm-scripts in FlintStone's image.
//
//   qosify.wan (interface, netifd "wan")  disabled, bandwidth_up/_down ("<n>mbit")
//   qosify @defaults[0] list defaults     mapping files; FlintStone's category
//                                         files are added or removed here
//
// qosify itself moves small-packet flows (games, voice) ahead (dscp_prio) and
// keeps the stock defaults (DNS and NTP first).
//
// WAN2 (multi-WAN, network interface `wanb`: a port, WiFi repeater or USB
// tether) gets its own section, qosify.wanb, with its own limits: shaped only
// while both limits are set.

import type { UciConfig } from '../api/types';
import { bool, diffSection, list, sectionsOfType, str, type UciOp } from '../api/uci';

export const QOS_IFACE = 'wan';
export const QOS_IFACE2 = 'wanb';
export const CATEGORY_FILES = {
  gaming: '/usr/share/flintstone/qos/gaming.conf',
  calls: '/usr/share/flintstone/qos/calls.conf',
} as const;
export type Category = keyof typeof CATEGORY_FILES;

export interface Qos {
  enabled: boolean;
  /** Mbps; 0 when not set. */
  down: number;
  up: number;
  categories: Record<Category, boolean>;
  /** WAN2's limits in Mbps; 0 when not shaped. */
  down2: number;
  up2: number;
  /** Section names, for the ops. */
  defaults?: string;
}

export interface QosDraft {
  enabled: boolean;
  /** Mbps, as typed. */
  down: string;
  up: string;
  categories: Record<Category, boolean>;
  /** WAN2, as typed; both empty: WAN2 not shaped. */
  down2: string;
  up2: string;
}

/** "100mbit", "1gbit", "500kbit" -> Mbps. */
export function toMbps(v: string | undefined): number {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(k|m|g)?(?:bit)?\s*$/i.exec(v ?? '');
  if (!m) return 0;
  const n = Number(m[1]);
  const unit = (m[2] ?? 'm').toLowerCase();
  return unit === 'g' ? n * 1000 : unit === 'k' ? n / 1000 : n;
}

export function readQos(cfg: UciConfig): Qos {
  const iface = cfg[QOS_IFACE];
  const defaults = sectionsOfType(cfg, 'defaults')[0];
  const files = list(defaults?.defaults);
  const up = str(iface?.bandwidth_up) ?? str(iface?.bandwidth);
  const down = str(iface?.bandwidth_down) ?? str(iface?.bandwidth);
  const iface2 = cfg[QOS_IFACE2];
  const on2 = !!iface2 && !bool(iface2.disabled, false);
  return {
    enabled: !!iface && !bool(iface.disabled, false),
    down: toMbps(down),
    up: toMbps(up),
    down2: on2 ? toMbps(str(iface2.bandwidth_down) ?? str(iface2.bandwidth)) : 0,
    up2: on2 ? toMbps(str(iface2.bandwidth_up) ?? str(iface2.bandwidth)) : 0,
    categories: { gaming: files.includes(CATEGORY_FILES.gaming), calls: files.includes(CATEGORY_FILES.calls) },
    defaults: defaults?.['.name'],
  };
}

export function qosDraft(q: Qos): QosDraft {
  const m = (v: number) => (v ? String(v) : '');
  return { enabled: q.enabled, down: m(q.down), up: m(q.up), categories: { ...q.categories }, down2: m(q.down2), up2: m(q.up2) };
}

export function validateQos(d: QosDraft, wan2 = false): Partial<Record<'down' | 'up' | 'down2' | 'up2', string>> {
  const e: Partial<Record<'down' | 'up' | 'down2' | 'up2', string>> = {};
  if (!d.enabled) return e;
  const bad = (v: string) => !/^\d+(\.\d+)?$/.test(v) || Number(v) <= 0 || Number(v) > 100_000;
  if (bad(d.down)) e.down = 'Enter your download speed in Mbps.';
  if (bad(d.up)) e.up = 'Enter your upload speed in Mbps.';
  if (wan2 && (d.down2 || d.up2)) {
    if (bad(d.down2)) e.down2 = 'Enter WAN2’s download speed in Mbps, or leave both empty.';
    if (bad(d.up2)) e.up2 = 'Enter WAN2’s upload speed in Mbps, or leave both empty.';
  }
  return e;
}

const mbit = (v: string) => `${Number(v)}mbit`;

/** WAN1's CAKE options for a new WAN2 section (not its name, limits or state). */
function inherit(iface: UciConfig[string] | undefined): Record<string, string> {
  const keep = ['overhead_type', 'ingress', 'egress', 'mode', 'nat', 'host_isolate', 'autorate_ingress', 'multiqueue'];
  return Object.fromEntries(keep.flatMap((k) => (typeof iface?.[k] === 'string' ? [[k, iface[k] as string]] : [])));
}

/**
 * `wan2`: WAN2 exists (network.wanb). Its section is shaped while Smart
 * Queues is on and both its limits are set, and off otherwise.
 */
export function qosOps(d: QosDraft, cfg: UciConfig, wan2 = false): UciOp[] {
  const ops: UciOp[] = [];
  const iface = cfg[QOS_IFACE];
  const values = d.enabled
    ? { name: QOS_IFACE, disabled: '0', bandwidth_down: mbit(d.down), bandwidth_up: mbit(d.up), bandwidth: '' }
    : { disabled: '1' };
  if (iface) ops.push(...diffSection('qosify', QOS_IFACE, iface, values));
  else if (d.enabled)
    ops.push({
      op: 'add',
      config: 'qosify',
      type: 'interface',
      name: QOS_IFACE,
      values: { name: QOS_IFACE, disabled: '0', bandwidth_down: mbit(d.down), bandwidth_up: mbit(d.up) },
    });

  const iface2 = cfg[QOS_IFACE2];
  const on2 = wan2 && d.enabled && !!d.down2 && !!d.up2;
  if (on2) {
    const v2 = { name: QOS_IFACE2, disabled: '0', bandwidth_down: mbit(d.down2), bandwidth_up: mbit(d.up2) };
    if (iface2) ops.push(...diffSection('qosify', QOS_IFACE2, iface2, { ...v2, bandwidth: '' }));
    // Same CAKE settings as WAN1 (the stock section's), apart from name and limits.
    else
      ops.push({
        op: 'add',
        config: 'qosify',
        type: 'interface',
        name: QOS_IFACE2,
        values: { ...inherit(iface), ...v2 },
      });
  } else if (iface2 && !bool(iface2.disabled, false)) {
    ops.push(...diffSection('qosify', QOS_IFACE2, iface2, { disabled: '1' }));
  }

  const defaults = sectionsOfType(cfg, 'defaults')[0];
  const ours = Object.values(CATEGORY_FILES) as string[];
  const files = [
    ...list(defaults?.defaults).filter((f) => !ours.includes(f)),
    ...(Object.keys(CATEGORY_FILES) as Category[]).filter((c) => d.categories[c]).map((c) => CATEGORY_FILES[c]),
  ];
  if (defaults) ops.push(...diffSection('qosify', defaults['.name'], defaults, { defaults: files }));
  else if (files.length) ops.push({ op: 'add', config: 'qosify', type: 'defaults', values: { defaults: ['/etc/qosify/*.conf', ...files] } });
  return ops;
}
