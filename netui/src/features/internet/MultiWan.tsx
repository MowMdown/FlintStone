import { useMemo, useState } from 'preact/hooks';
import { useMwanStatus, useUci, useWifiScan, useWifiState } from '../../api/queries';
import { useApply } from '../../api/useApply';
import type { MwanInterfaceStatus, UciConfig } from '../../api/types';
import { useSwitch } from '../../model/hooks';
import {
  multiWanDraft,
  multiWanOps,
  readMultiWan,
  needsKey,
  removeMultiWanOps,
  staSecurityFor,
  validateMultiWan,
  wan2Ports,
  WAN1,
  WAN2,
  type MultiWan,
  type MultiWanDraft,
  type MultiWanMode,
  type StaSecurity,
  type Wan2Source,
} from '../../model/multiwan';
import { normalizeScan, type Neighbor } from '../../model/rf';
import { assignedDevices, WAN_CHOICES } from '../../model/wanChoice';
import { BAND_LABEL, frequencyBand, type Band } from '../../model/wifi';
import { isDfs } from '../../model/radio';
import { sectionsOfType, str } from '../../api/uci';
import { useDraft } from '../../lib/useDraft';
import { Drawer, Modal } from '../../components/overlay';
import { IconEthernet, IconExternal, IconGlobe, IconLock, IconPhone, IconRefresh, IconWifi } from '../../components/icons';
import { Banner, Button, Card, Detail, Dot, Field, FormSection, Pill, Spinner, ToggleRow } from '../../components/ui';
import { useAddonRemoved } from '../../api/packages';
import { AddonCard } from '../../components/InstallAddon';

const PLAN = { returnTo: '/settings/internet', disruptive: true };

const MODE_TEXT: Record<MultiWanMode, { label: string; hint: string }> = {
  failover: { label: 'Failover', hint: 'Everything uses WAN1. WAN2 takes over when WAN1 stops answering, and hands back when it recovers.' },
  balance: { label: 'Load balance', hint: 'New connections are spread over both. Sites that care about your address (banking) stay on one; if either fails, the other carries everything.' },
};

const SOURCE_TEXT: Record<Wan2Source, { label: string; hint: string }> = {
  port: { label: 'Ethernet port', hint: 'A second modem or router on a spare port.' },
  wifi: { label: 'WiFi (repeater)', hint: 'Join another WiFi network, like a hotel, café or phone hotspot.' },
  usb: { label: 'USB tethering', hint: 'A phone or mobile hotspot plugged into the USB port.' },
};
const SOURCE_ICON = { port: IconEthernet, wifi: IconWifi, usb: IconPhone };

export const SECURITY_LABEL: Record<StaSecurity, string> = {
  none: 'Open (no password)',
  owe: 'Enhanced Open (OWE)',
  psk2: 'WPA2',
  'sae-mixed': 'WPA2/WPA3',
  sae: 'WPA3',
};

/** Radios by band from the wireless config: { radio0: '2g', ... }. */
export function radioBands(wireless: UciConfig | undefined): { name: string; band: Band }[] {
  return sectionsOfType(wireless ?? {}, 'wifi-device').flatMap((r) => {
    const band = str(r.band) as Band | undefined;
    return band ? [{ name: r['.name'], band }] : [];
  });
}

export function sourceLabel(m: MultiWan): string {
  if (m.source === 'wifi') return `WiFi: ${m.ssid ?? '?'}`;
  if (m.source === 'usb') return 'USB';
  return m.port ?? '?';
}

/** What the network picker fills in: WAN2's repeater or hotel mode's WiFi. */
export type StaDraft = Pick<MultiWanDraft, 'radio' | 'ssid' | 'security' | 'key'>;

const DFS_HINT = 'Radar-checked (DFS) channel: WiFi on this radio pauses for about a minute while it connects.';

/**
 * Nearby networks to join as a WiFi client. Scans every radio's access point
 * once (scanning briefly takes the radio off-channel), strongest first, one
 * row per network name and band.
 */
export function NetworkPicker({ radios, draft, update }: { radios: { name: string; band: Band }[]; draft: StaDraft; update: (p: Partial<StaDraft>) => void }) {
  const live = useWifiState();
  const seen = new Set<string>();
  const aps = live.devices.filter((d) => {
    const phy = d.info?.phy;
    if (!phy || !frequencyBand(d.info?.frequency) || (d.info?.mode ?? 'Master') !== 'Master' || seen.has(phy)) return false;
    seen.add(phy);
    return true;
  });
  const scan = useWifiScan(aps.map((d) => d.ifname));
  const own = new Set(live.devices.map((d) => d.info?.bssid?.toLowerCase()));
  const best = new Map<string, Neighbor>();
  for (const n of scan.results.flatMap((r) => (r.data ? normalizeScan(r.data, r.ifname) : []))) {
    if (!n.ssid || n.mesh || own.has(n.bssid)) continue;
    const k = `${n.ssid}\u0000${n.band}`;
    if (!best.has(k) || best.get(k)!.signal < n.signal) best.set(k, n);
  }
  const found = [...best.values()].sort((a, b) => b.signal - a.signal);
  const pick = (n: Neighbor) => {
    const radio = radios.find((r) => r.band === n.band)?.name;
    const security = staSecurityFor(n.security);
    if (!radio || !security) return;
    update({ ssid: n.ssid!, radio, security, key: security === draft.security && n.ssid === draft.ssid ? draft.key : '' });
  };
  const scanned = scan.results.some((r) => r.data);

  return (
    <div class="space-y-2 py-2">
      <div class="flex items-center justify-between">
        <span class="text-xs text-muted">{scanned ? `${found.length} networks nearby` : 'Find networks in range.'}</span>
        <Button onClick={() => void scan.scan()} disabled={scan.scanning || aps.length === 0}>
          {scan.scanning ? <Spinner /> : <IconRefresh size={14} />} {scan.scanning ? 'Scanning…' : 'Scan'}
        </Button>
      </div>
      {found.length > 0 && (
        <ul class="max-h-64 divide-y divide-line overflow-y-auto rounded-md border border-line">
          {found.map((n) => {
            const usable = !!staSecurityFor(n.security) && radios.some((r) => r.band === n.band);
            const chosen = n.ssid === draft.ssid && radios.find((r) => r.name === draft.radio)?.band === n.band;
            return (
              <li key={n.bssid}>
                <button
                  type="button"
                  class={`flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-hover disabled:opacity-50 ${chosen ? 'bg-accent-soft' : ''}`}
                  disabled={!usable}
                  onClick={() => pick(n)}
                  title={usable ? undefined : `${n.security} networks are not supported here`}
                >
                  <span class="min-w-0 flex-1 truncate">{n.ssid}</span>
                  {n.security !== 'Open' && <IconLock size={12} class="text-muted" />}
                  {n.band === '5g' && isDfs(n.mhz) && (
                    <span class="text-xs text-warn" title={DFS_HINT}>
                      DFS
                    </span>
                  )}
                  <span class="text-xs text-muted">{BAND_LABEL[n.band]}</span>
                  <span class="w-16 text-right font-mono text-xs text-muted">{n.signal} dBm</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function StatusPill({ s }: { s?: MwanInterfaceStatus }) {
  // mwan3 reports an enabled interface without link as "disabled" (tracking paused).
  const status = s?.enabled && !s.up && s.status !== 'connecting' ? 'down' : (s?.status ?? 'unknown');
  const tone = status === 'online' ? 'ok' : status === 'connecting' ? 'warn' : status === 'disabled' || status === 'unknown' ? 'neutral' : 'bad';
  const label =
    status === 'online'
      ? 'Online'
      : status === 'offline'
        ? 'Offline'
        : status === 'down'
          ? 'No connection'
          : status === 'connecting'
            ? 'Connecting'
            : status === 'disabled'
              ? 'Off'
              : 'Not tracked';
  return (
    <span class="inline-flex items-center gap-1.5">
      {tone !== 'neutral' && <Dot tone={tone} />}
      {label}
    </span>
  );
}

export function MultiWanDrawer({
  mwan3,
  network,
  firewall,
  wireless,
  onClose,
}: {
  mwan3: UciConfig;
  network: UciConfig;
  firewall: UciConfig;
  wireless?: UciConfig;
  onClose: () => void;
}) {
  const apply = useApply();
  const { sw } = useSwitch();
  const m = useMemo(() => readMultiWan(network, mwan3, wireless), [network, mwan3, wireless]);
  const ports = sw ? wan2Ports(sw, m.port) : [];
  const radios = radioBands(wireless);
  const source = useMemo(
    () => (sw ? multiWanDraft(m, ports.filter((p) => !p.carrier).map((p) => p.name), radios.map((r) => r.name)) : undefined),
    [m, sw],
  );
  const { draft, dirty, update } = useDraft<MultiWanDraft | undefined>(source);
  if (!draft || !sw) return null;
  const errors = validateMultiWan(draft);
  const valid = Object.keys(errors).length === 0;
  const chosen = ports.find((p) => p.name === draft.port);
  const submit = () =>
    void apply.start(multiWanOps(draft, { network, firewall, mwan3, sw, wireless }), { ...PLAN, onConfirmed: onClose });
  const text = (key: 'address' | 'prefix' | 'gateway' | 'dns', label: string, hint?: string) => (
    <Field label={label} stacked error={errors[key]} hint={hint}>
      {(id) => <input id={id} class="input font-mono" value={draft[key]} onInput={(e) => update({ [key]: e.currentTarget.value.trim() })} />}
    </Field>
  );

  return (
    <Drawer
      title="Second internet connection (WAN2)"
      subtitle="Failover or load balancing with mwan3"
      icon={<IconGlobe size={20} />}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={apply.busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={apply.busy || !valid || (m.enabled && !dirty)}>
            Apply Changes
          </Button>
        </>
      }
    >
      <div class="px-5">
        <FormSection title="Source">
          <div role="radiogroup" aria-label="Source" class="grid grid-cols-3 gap-2 py-2">
            {(Object.keys(SOURCE_TEXT) as Wan2Source[]).map((k) => {
              const Icon = SOURCE_ICON[k];
              return (
                <label
                  key={k}
                  class="flex cursor-pointer flex-col items-center gap-1 rounded-md border border-line p-3 text-center has-[:checked]:border-accent has-[:checked]:bg-accent-soft"
                >
                  <input type="radio" name="wan2-source" class="sr-only" checked={draft.source === k} onChange={() => update({ source: k })} />
                  <Icon size={20} />
                  <span class="text-sm">{SOURCE_TEXT[k].label}</span>
                </label>
              );
            })}
          </div>
          <p class="pb-2 text-xs text-muted">{SOURCE_TEXT[draft.source].hint}</p>
        </FormSection>
        {draft.source === 'port' && (
          <FormSection title="Port">
            <Field label="Port" stacked error={errors.port} hint="The port leaves the LAN and becomes an internet port. Plug the second modem or router into it.">
              {(id) => (
                <select id={id} class="input" value={draft.port} onChange={(e) => update({ port: e.currentTarget.value })}>
                  {ports.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name}
                      {p.name === m.port ? ' (WAN2 now)' : p.carrier ? ' (something is plugged in)' : ''}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {chosen?.carrier && chosen.name !== m.port && (
              <Banner tone="warn" role="status">
                Something is plugged into {chosen.name}. It loses its LAN connection; if that is this computer, use another port.
              </Banner>
            )}
          </FormSection>
        )}
        {draft.source === 'wifi' && (
          <FormSection title="WiFi network">
            <NetworkPicker radios={radios} draft={draft} update={update} />
            <Field label="Network name" stacked error={errors.ssid}>
              {(id) => <input id={id} class="input" value={draft.ssid} onInput={(e) => update({ ssid: e.currentTarget.value })} />}
            </Field>
            <Field label="Radio" stacked error={errors.radio} hint="This radio’s own WiFi moves to the other network’s channel.">
              {(id) => (
                <select id={id} class="input" value={draft.radio} onChange={(e) => update({ radio: e.currentTarget.value })}>
                  {radios.map((r) => (
                    <option key={r.name} value={r.name}>
                      {BAND_LABEL[r.band]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Security" stacked>
              {(id) => (
                <select id={id} class="input" value={draft.security} onChange={(e) => update({ security: e.currentTarget.value as StaSecurity })}>
                  {(Object.keys(SECURITY_LABEL) as StaSecurity[]).map((k) => (
                    <option key={k} value={k}>
                      {SECURITY_LABEL[k]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {needsKey(draft.security) && (
              <Field label="Password" stacked error={errors.key}>
                {(id) => (
                  <input id={id} class="input font-mono" type="password" autocomplete="off" value={draft.key} onInput={(e) => update({ key: e.currentTarget.value })} />
                )}
              </Field>
            )}
          </FormSection>
        )}
        {draft.source === 'usb' && (
          <FormSection title="USB">
            <p class="py-2 text-sm text-muted">
              Plug a phone into the USB port and turn on USB tethering (on an iPhone: Personal Hotspot, then tap Trust), or plug
              in a USB mobile hotspot. It connects by itself whenever it is plugged in.
            </p>
          </FormSection>
        )}
        <FormSection title="Connection">
          <Field label="Connection type" stacked>
            {(id) => (
              <select id={id} class="input" value={draft.proto} onChange={(e) => update({ proto: e.currentTarget.value as 'dhcp' | 'static' })}>
                <option value="dhcp">DHCP (automatic)</option>
                <option value="static">Static IP</option>
              </select>
            )}
          </Field>
          {draft.proto === 'static' && (
            <>
              {text('address', 'IP address')}
              {text('prefix', 'Prefix length', 'For example 24 for 255.255.255.0.')}
              {text('gateway', 'Gateway')}
              {text('dns', 'DNS servers', 'Separate with commas.')}
            </>
          )}
        </FormSection>
        <FormSection title="How to use it">
          <div role="radiogroup" aria-label="Mode" class="space-y-2 py-2">
            {(Object.keys(MODE_TEXT) as MultiWanMode[]).map((k) => (
              <label key={k} class="flex cursor-pointer items-start gap-3 rounded-md border border-line p-3 has-[:checked]:border-accent">
                <input type="radio" name="mwan-mode" class="mt-1" checked={draft.mode === k} onChange={() => update({ mode: k })} />
                <span>
                  <span class="block">{MODE_TEXT[k].label}</span>
                  <span class="block text-xs text-muted">{MODE_TEXT[k].hint}</span>
                </span>
              </label>
            ))}
          </div>
          {draft.source === 'wifi' && draft.mode === 'failover' && (
            <ToggleRow
              label="Stay idle while WAN1 works"
              hint="The repeater connects only when WAN1 goes down, and goes idle a minute after it is back. Switching over takes about a minute, and WiFi on that radio pauses for a few seconds each time."
              checked={draft.standby}
              onChange={(standby) => update({ standby })}
            />
          )}
          <p class="pb-2 text-xs text-muted">
            Each connection is checked by pinging public DNS servers. IPv6 stays on WAN1.
          </p>
        </FormSection>
      </div>
    </Drawer>
  );
}

/** Devices with a connection of their own (Clients › device › Internet connection). */
function AssignedDevices({ mwan3, dhcp }: { mwan3: UciConfig; dhcp?: UciConfig }) {
  const devices = assignedDevices(mwan3);
  if (!devices.length) {
    return <p class="pt-2 text-xs text-muted">Choose a device’s connection in Clients › the device › Settings.</p>;
  }
  const names = new Map<string, string>();
  for (const h of sectionsOfType(dhcp ?? {}, 'host')) {
    const name = str(h.name);
    const macs = Array.isArray(h.mac) ? h.mac : typeof h.mac === 'string' ? h.mac.split(/\s+/) : [];
    if (name) for (const mac of macs) names.set(mac.toLowerCase(), name);
  }
  return (
    <div class="pt-3">
      <p class="pb-1 text-xs font-medium">Devices with their own connection</p>
      <ul class="divide-y divide-line text-sm">
        {devices.map((d) => (
          <li key={d.section} class="flex justify-between py-1.5">
            <span class="truncate">{names.get(d.mac) ?? d.ip ?? d.mac}</span>
            <span class="text-muted">{WAN_CHOICES[d.choice].label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * WAN2 with mwan3. Shows the live state of both connections; set up, edit and
 * remove go through the apply flow (the port change moves LAN membership).
 */
export function MultiWanCard({ network, firewall }: { network: UciConfig; firewall?: UciConfig }) {
  const apply = useApply();
  const mwan3 = useUci('mwan3');
  const wireless = useUci('wireless');
  const dhcp = useUci('dhcp');
  const status = useMwanStatus(!!mwan3.data);
  const removed = useAddonRemoved('multiwan');
  const { sw } = useSwitch();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);

  if (mwan3.isPending) return null;
  if (!mwan3.data || !firewall || removed) {
    return (
      <AddonCard addon="multiwan" title="Multi-WAN">Add a second internet connection for failover or load balancing.</AddonCard>
    );
  }
  const m = readMultiWan(network, mwan3.data, wireless.data);
  if (!m.supported) {
    return (
      <Card title="Multi-WAN">
        <p class="text-muted">
          mwan3 has a custom setup here, so netui leaves it alone.{' '}
          <a class="inline-flex items-center gap-1 text-accent hover:underline" href="/cgi-bin/luci/admin/network/mwan3" target="_blank" rel="noreferrer">
            Manage it in LuCI <IconExternal size={12} />
          </a>
        </p>
      </Card>
    );
  }
  const live = status.data?.interfaces;

  return (
    <Card
      title="Multi-WAN"
      actions={
        m.enabled ? (
          <>
            <Button onClick={() => setRemoving(true)} disabled={apply.busy}>
              Remove WAN2
            </Button>
            <Button onClick={() => setEditing(true)} disabled={apply.busy}>
              Edit
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={() => setEditing(true)} disabled={apply.busy || !sw}>
            Add WAN2
          </Button>
        )
      }
    >
      {m.enabled ? (
        <Detail
          rows={[
            ['Mode', m.mode === 'custom' ? <Pill>Custom policy</Pill> : MODE_TEXT[m.mode].label],
            ['WAN1', <StatusPill s={live?.[WAN1]} />],
            [
              `WAN2 (${sourceLabel(m)})`,
              // On standby WAN2 waits while WAN1 works: not a lost connection.
              m.idle || (m.standby && live?.[WAN1]?.status === 'online' && live?.[WAN2]?.status !== 'online') ? (
                <span class="inline-flex items-center gap-1.5">
                  <Dot tone="warn" />
                  Standby
                </span>
              ) : (
                <StatusPill s={live?.[WAN2]} />
              ),
            ],
          ]}
        />
      ) : null}
      {m.enabled && <AssignedDevices mwan3={mwan3.data} dhcp={dhcp.data} />}
      {m.enabled ? null : (
        <p class="text-muted">
          Add a second internet connection: a spare port, another WiFi network (repeater) or a phone over USB. netui keeps
          you online through it when the primary one fails, or spreads traffic over both.
        </p>
      )}
      {editing && (
        <MultiWanDrawer mwan3={mwan3.data} network={network} firewall={firewall} wireless={wireless.data} onClose={() => setEditing(false)} />
      )}
      {removing && sw && (
        <Modal
          title="Remove WAN2?"
          onClose={() => setRemoving(false)}
          footer={
            <>
              <Button onClick={() => setRemoving(false)}>Cancel</Button>
              <Button
                variant="danger"
                onClick={() => {
                  setRemoving(false);
                  void apply.start(removeMultiWanOps({ network, firewall, mwan3: mwan3.data!, sw, wireless: wireless.data }), PLAN);
                }}
              >
                Remove
              </Button>
            </>
          }
        >
          <p class="text-muted">
            Only WAN1 carries traffic afterwards
            {m.source === 'port' ? `, and ${m.port} goes back to being a LAN port` : m.source === 'wifi' ? `, and the router leaves ${m.ssid}` : ''}.
            {assignedDevices(mwan3.data!).length > 0 && ' Devices with their own connection go back to automatic.'}
          </p>
        </Modal>
      )}
    </Card>
  );
}
