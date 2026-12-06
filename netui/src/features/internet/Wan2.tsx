import { useState } from 'preact/hooks';
import type { DeviceStatusMap, InterfaceStatus, UciConfig } from '../../api/types';
import { wan2State, WAN2_STATE, type MultiWan } from '../../model/multiwan';
import { formatDuration } from '../../lib/format';
import { IconGlobe } from '../../components/icons';
import { Button, Card, Detail, Dot, Pill, Stat } from '../../components/ui';
import { MultiWanDrawer } from './MultiWan';
import { PROTO_LABEL, speed } from './Wan';

const defaultRoute = (i?: InterfaceStatus) => i?.route?.find((r) => r.target === '0.0.0.0' && r.mask === 0);

/**
 * FlintStone: WAN2's live status, laid out like WAN1's card. Shown while
 * multi-WAN is on; Edit opens the multi-WAN editor.
 */
export function Wan2StatusCard({
  m,
  live,
  live6,
  devices,
  mwan3,
  network,
  firewall,
  wireless,
}: {
  m: MultiWan;
  live?: InterfaceStatus;
  live6?: InterfaceStatus;
  devices?: DeviceStatusMap;
  mwan3: UciConfig;
  network: UciConfig;
  firewall: UciConfig;
  wireless?: UciConfig;
}) {
  const [editing, setEditing] = useState(false);
  const dev = devices?.[live?.l3_device ?? live?.device ?? m.port ?? ''];
  const online = !!live?.up && !!defaultRoute(live) && dev?.carrier !== false;
  const state = wan2State(m, online, live?.pending);
  const v4 = live?.['ipv4-address']?.[0];
  const v6 = live6?.['ipv6-address']?.[0] ?? live?.['ipv6-address']?.[0];
  const { label, tone } = WAN2_STATE[state];
  const ssid = `“${m.ssid ?? ''}”`;
  // FlintStone standby: the repeater stays disconnected while WAN1 works (build's standby service).
  const note = !m.standby
    ? undefined
    : m.idle
      ? `On standby: disconnected while WAN1 works. It joins ${ssid} as soon as WAN1 goes down.`
      : online
        ? 'Awake because WAN1 went down, and carrying the traffic. It goes back on standby about a minute after WAN1 is back.'
        : `WAN1 is down: joining ${ssid}.`;
  const via =
    m.source === 'wifi' ? (
      `WiFi “${m.ssid ?? ''}”`
    ) : m.source === 'usb' ? (
      'USB phone or modem'
    ) : (
      <span class="font-mono text-xs">{m.port || '—'}</span>
    );
  const link = m.source === 'port' ? speed(dev) : dev ? (dev.carrier ? 'Connected' : 'Not connected') : undefined;
  return (
    <Card
      title={
        <span class="inline-flex items-center gap-2">
          <IconGlobe size={16} class="text-muted" /> Secondary (WAN2)
        </span>
      }
      actions={
        <>
          <Pill tone={tone}>
            <Dot tone={tone} /> {label}
          </Pill>
          <Button onClick={() => setEditing(true)}>Edit</Button>
        </>
      }
    >
      <div class="grid grid-cols-2 gap-4 pb-4 sm:grid-cols-4">
        <Stat label="IPv4 address" value={v4 ? v4.address : '—'} hint={v4 && `/${v4.mask}`} />
        <Stat label="Gateway" value={defaultRoute(live)?.nexthop ?? '—'} />
        <Stat label="Uptime" value={online && live?.uptime != null ? formatDuration(live.uptime) : '—'} />
        <Stat label="Connection" value={PROTO_LABEL[m.proto] ?? m.proto} />
      </div>
      {note && <p class="pb-3 text-muted">{note}</p>}
      <Detail
        rows={[
          [m.source === 'port' ? 'Port' : 'Via', via],
          ...(m.standby ? [['Standby mode', m.idle ? 'Waiting for WAN1 to go down' : 'Awake'] as [string, string]] : []),
          ['Link', m.idle ? 'Disconnected on standby' : link],
          ['MAC address', dev?.macaddr ? <span class="font-mono text-xs">{dev.macaddr}</span> : undefined],
          ['DNS servers', live?.['dns-server']?.length ? live['dns-server'].join(', ') : undefined],
          [
            'IPv6',
            v6 ? (
              <span class="font-mono text-xs">
                {v6.address}/{v6.mask}
              </span>
            ) : (
              'No address'
            ),
          ],
        ]}
      />
      {editing && <MultiWanDrawer mwan3={mwan3} network={network} firewall={firewall} wireless={wireless} onClose={() => setEditing(false)} />}
    </Card>
  );
}
