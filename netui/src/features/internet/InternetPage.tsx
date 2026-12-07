import { useMemo, useState } from 'preact/hooks';
import { firstError, useDevices, useInterfaces, useUci } from '../../api/queries';
import { normalizeWan, wanExposure, wanL3Device } from '../../model/internet';
import { lanUplink, uplinkOnline, wanNetworks } from '../../model/network';
import { NatNotice } from '../../components/NatNotice';
import { IconExternal } from '../../components/icons';
import { Card, LoadError, Page, Spinner } from '../../components/ui';
import { DdnsCard, SqmCard, UpnpCard } from './Services';
import { LanUplinkCard, WanDrawer, WanStatusCard } from './Wan';
import { SpeedTestCard } from './SpeedTest';
import { MultiWanCard } from './MultiWan';
import { QosCard } from './Qos';
import { OffloadCard } from './Offload';
import { PacketSteeringCard } from './PacketSteering';
import { Wan2StatusCard } from './Wan2';
import { readMultiWan, WAN2 } from '../../model/multiwan';
import type { UciConfig } from '../../api/types';

/** What WAN2 is, for Smart Queues' WAN2 limits; undefined without one. */
function wan2Label(network: UciConfig | undefined): string | undefined {
  if (!network?.[WAN2]) return undefined;
  const m = readMultiWan(network, {});
  return m.source === 'usb' ? 'USB tethering' : m.source === 'wifi' || !m.port ? 'WiFi repeater' : m.port;
}
import { usePackages } from '../../api/packages';
import { AddonCard } from '../../components/InstallAddon';

const LUCI = '/cgi-bin/luci/admin';

function LuciLink({ href, children }: { href: string; children: string }) {
  return (
    <a class="inline-flex items-center gap-1 text-accent hover:underline" href={`${LUCI}/${href}`} target="_blank" rel="noreferrer">
      {children} <IconExternal size={12} />
    </a>
  );
}

/**
 * Internet settings: the primary WAN (status + editor), Smart Queues, UPnP
 * and Dynamic DNS. The last three only show when their package's config
 * exists; otherwise the page links to LuCI.
 */
export function InternetPage() {
  const ifaces = useInterfaces();
  const devices = useDevices(10_000);
  const network = useUci('network');
  const firewall = useUci('firewall');
  // Optional packages: a read error (usually NOT_FOUND: not installed) hides the card.
  const sqm = useUci('sqm');
  // FlintStone: qosify replaces sqm-scripts; its card takes Smart Queues' place.
  const qosify = useUci('qosify');
  const upnpd = useUci('upnpd');
  const ddns = useUci('ddns');
  // Removing a package can leave its config behind: trust the router's package list too.
  const pkgs = usePackages().data?.addons;
  const gone = (a: 'multiwan' | 'upnp' | 'ddns') => pkgs?.[a]?.installed === false;
  // FlintStone: WAN2's status card.
  const mwan3 = useUci('mwan3');
  const wireless = useUci('wireless');
  const [editing, setEditing] = useState(false);

  const wan = useMemo(() => (network.data ? normalizeWan(network.data, firewall.data) : undefined), [network.data, firewall.data]);
  const live = ifaces.data?.interface.find((i) => i.interface === wan?.section);
  const live6 = ifaces.data?.interface.find((i) => i.interface === wan?.v6?.section || i.interface === `${wan?.section}_6`);
  const port = wan ? devices.data?.[wan.port] : undefined;
  const l3 = wan ? wanL3Device(wan, ifaces.data) : undefined;
  const m2 = network.data && mwan3.data ? readMultiWan(network.data, mwan3.data, wireless.data) : undefined;
  const live2 = ifaces.data?.interface.find((i) => i.interface === WAN2);
  const live2v6 = ifaces.data?.interface.find((i) => i.interface === `${WAN2}_6`);
  const viaLan = ifaces.data ? lanUplink(ifaces.data, wanNetworks(firewall.data)) : undefined;
  // Optional features whose package is missing: offered for install below.
  const missing = (
    [
      [!sqm.data && !sqm.isPending && !qosify.data && !qosify.isPending, 'sqm', 'Smart Queues', 'Keep calls and games smooth while the connection is busy.'],
      [(!upnpd.data && !upnpd.isPending) || gone('upnp'), 'upnp', 'UPnP', 'Let game consoles and apps open the ports they need.'],
      [(!ddns.data && !ddns.isPending) || gone('ddns'), 'ddns', 'Dynamic DNS', 'Give your home a name that follows its changing address.'],
    ] as const
  ).filter(([gone]) => gone);

  return (
    <Page title="Internet" subtitle="WAN connections, speed test, Smart Queues, UPnP and Dynamic DNS">
      <LoadError error={firstError(ifaces, network)} />
      {!ifaces.data || !network.data ? (
        <Spinner />
      ) : (
        <div class="grid grid-cols-1 gap-4">
          <NatNotice exposure={wanExposure(wan, ifaces.data)} />
          {viaLan && <LanUplinkCard uplink={viaLan} online={uplinkOnline(viaLan, devices.data)} />}
          {wan ? (
            <WanStatusCard wan={wan} live={live} live6={live6} port={port} unused={!!viaLan} onEdit={() => setEditing(true)} />
          ) : viaLan ? null : (
            <Card title="Primary (WAN1)">
              <p class="text-muted">
                No WAN interface found. <LuciLink href="network/network">Set one up in LuCI</LuciLink>
              </p>
            </Card>
          )}
          {m2?.supported && m2.enabled && !gone('multiwan') && firewall.data && mwan3.data && (
            <Wan2StatusCard
              m={m2}
              live={live2}
              live6={live2v6}
              devices={devices.data}
              mwan3={mwan3.data}
              network={network.data}
              firewall={firewall.data}
              wireless={wireless.data}
            />
          )}
          <MultiWanCard network={network.data} firewall={firewall.data} />
          <SpeedTestCard />
          {qosify.data ? <QosCard cfg={qosify.data} wan2={wan2Label(network.data)} fw={firewall.data} /> : sqm.data && l3 && <SqmCard cfg={sqm.data} wanL3={l3} fw={firewall.data} />}
          {firewall.data && <OffloadCard fw={firewall.data} sqm={sqm.data} qosify={qosify.data} />}
          <PacketSteeringCard network={network.data} />
          {upnpd.data && !gone('upnp') && <UpnpCard cfg={upnpd.data} />}
          {ddns.data && !gone('ddns') && wan && <DdnsCard cfg={ddns.data} wan={wan.section} wan6={wan.v6?.section} />}
          {missing.map(([, addon, title, text]) => (
            <AddonCard key={addon} addon={addon} title={title}>
              {text}
            </AddonCard>
          ))}
          <Card title="Advanced">
            <div class="space-y-3">
              <p class="text-muted">
                More WAN interfaces and tunnels are managed in LuCI: <LuciLink href="network/network">Interfaces</LuciLink>
              </p>
            </div>
          </Card>
        </div>
      )}
      {editing && wan && network.data && (
        <WanDrawer wan={wan} network={network.data} sqm={sqm.data} portMac={port?.macaddr} onClose={() => setEditing(false)} />
      )}
    </Page>
  );
}
