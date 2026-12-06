// FlintStone: flow offloading (firewall defaults flow_offloading / flow_offloading_hw).

import type { UciConfig } from '../api/types';
import { bool, diffSection, sectionsOfType, type UciOp } from '../api/uci';
import { normalizePeople } from './people';
import { readQos } from './qos';
import { normalizeLimits } from './speedLimit';

export type Offload = 'off' | 'software' | 'hardware';

export function readOffload(fw: UciConfig): Offload {
  const d = sectionsOfType(fw, 'defaults')[0];
  if (!d || !bool(d.flow_offloading, false)) return 'off';
  return bool(d.flow_offloading_hw, false) ? 'hardware' : 'software';
}

/** Ops that set the mode; empty when nothing changes or there is no defaults section. */
export function offloadOps(fw: UciConfig, to: Offload): UciOp[] {
  const d = sectionsOfType(fw, 'defaults')[0];
  if (!d) return [];
  return diffSection('firewall', d['.name'], d, {
    flow_offloading: to === 'off' ? '' : '1',
    flow_offloading_hw: to === 'hardware' ? '1' : '',
  });
}

/** Features in use that hardware offloading would skip. */
export function hardwareBypasses(fw: UciConfig, sqm?: UciConfig, qosify?: UciConfig): string[] {
  const shaping =
    (!!qosify && readQos(qosify).enabled) || (!!sqm && sectionsOfType(sqm, 'queue').some((q) => bool(q.enabled, false)));
  const limits = normalizeLimits(fw).some((l) => l.enabled && (l.download || l.upload));
  const people = normalizePeople(fw).some((p) => p.macs.length && (p.paused || p.bedtimeOn));
  return [shaping && 'Smart Queues', limits && 'speed limits', people && 'pauses and bedtimes'].filter(Boolean) as string[];
}
