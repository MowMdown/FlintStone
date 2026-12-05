// FlintStone: Smart Queues & Priorities with qosify (CAKE plus a DSCP
// classifier), which replaces sqm-scripts in FlintStone's image.
//
//   qosify.wan (interface, netifd "wan")  disabled, bandwidth_up/_down ("<n>mbit")
//   qosify @defaults[0] list defaults     mapping files; FlintStone's category
//                                         files are added or removed here
//
// qosify itself moves small-packet flows (games, voice) ahead (dscp_prio) and
// keeps the stock defaults (DNS and NTP first). Only the primary WAN is shaped.

import type { UciConfig } from '../api/types';
import { bool, diffSection, list, sectionsOfType, str, type UciOp } from '../api/uci';

export const QOS_IFACE = 'wan';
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
  /** Section names, for the ops. */
  defaults?: string;
}

export interface QosDraft {
  enabled: boolean;
  /** Mbps, as typed. */
  down: string;
  up: string;
  categories: Record<Category, boolean>;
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
  return {
    enabled: !!iface && !bool(iface.disabled, false),
    down: toMbps(down),
    up: toMbps(up),
    categories: { gaming: files.includes(CATEGORY_FILES.gaming), calls: files.includes(CATEGORY_FILES.calls) },
    defaults: defaults?.['.name'],
  };
}

export function qosDraft(q: Qos): QosDraft {
  return { enabled: q.enabled, down: q.down ? String(q.down) : '', up: q.up ? String(q.up) : '', categories: { ...q.categories } };
}

export function validateQos(d: QosDraft): Partial<Record<'down' | 'up', string>> {
  const e: Partial<Record<'down' | 'up', string>> = {};
  if (!d.enabled) return e;
  const bad = (v: string) => !/^\d+(\.\d+)?$/.test(v) || Number(v) <= 0 || Number(v) > 100_000;
  if (bad(d.down)) e.down = 'Enter your download speed in Mbps.';
  if (bad(d.up)) e.up = 'Enter your upload speed in Mbps.';
  return e;
}

const mbit = (v: string) => `${Number(v)}mbit`;

export function qosOps(d: QosDraft, cfg: UciConfig): UciOp[] {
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
