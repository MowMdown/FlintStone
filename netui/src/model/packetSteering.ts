// FlintStone: packet steering (network.globals.packet_steering), spreading
// received packets over the CPU cores. netifd's own values: 0 off, 1 on (not
// the cores that take the NIC's interrupts), 2 on for all cores.

import type { UciConfig } from '../api/types';
import { diffSection, sectionsOfType, str, type UciOp } from '../api/uci';

export type PacketSteering = 'off' | 'on' | 'all';

const VALUE: Record<PacketSteering, string> = { off: '0', on: '1', all: '2' };

/** The globals section is always there on OpenWrt; without it there is nothing to edit. */
const globals = (network: UciConfig) => sectionsOfType(network, 'globals')[0];

/**
 * An unset option reads as On: a Flint 2 with none set steered received
 * packets to one core (rps_cpus 4), as 1 does.
 */
export function readPacketSteering(network: UciConfig): PacketSteering {
  const v = str(globals(network)?.packet_steering);
  if (v === '0') return 'off';
  return v === '2' ? 'all' : 'on';
}

/** Ops that set the mode; empty when nothing changes or there is no globals section. */
export function packetSteeringOps(network: UciConfig, to: PacketSteering): UciOp[] {
  const g = globals(network);
  if (!g || readPacketSteering(network) === to) return [];
  return diffSection('network', g['.name'], g, { packet_steering: VALUE[to] });
}
