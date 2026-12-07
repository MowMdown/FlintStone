// FlintStone hotel mode (model/hotel.ts): the settings drawer, the status rows
// for the Mode card, and the sign-in banner across the top.

import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { useLeases, useUci } from '../../api/queries';
import { useApply } from '../../api/useApply';
import { getSession } from '../../api/ubus';
import { useMode, type HotelState, type HotelStatus } from '../../api/mode';
import type { UciConfig } from '../../api/types';
import { cloneCandidates, hotelOps, readHotel, validateHotel, type HotelSettings, type HotelUplink } from '../../model/hotel';
import { needsKey, type StaSecurity } from '../../model/multiwan';
import { NetworkPicker, radioBands, SECURITY_LABEL } from '../internet/MultiWan';
import { BAND_LABEL } from '../../model/wifi';
import { Drawer } from '../../components/overlay';
import { IconEthernet, IconExternal, IconWifi } from '../../components/icons';
import { Banner, Button, Detail, Dot, Field, FormSection, Segmented, ToggleRow } from '../../components/ui';

const PLAN = { returnTo: '/settings/system' };

export const HOTEL_HINT =
  'Use the hotel’s WiFi (or the Ethernet jack in the room) as the internet. Your devices stay on your own WiFi and are seen by the hotel as one device.';

const STATE: Record<HotelState, { label: string; tone: 'ok' | 'warn' | 'bad' | 'neutral' }> = {
  online: { label: 'Online', tone: 'ok' },
  login: { label: 'Sign-in needed', tone: 'warn' },
  no_internet: { label: 'No internet', tone: 'bad' },
  connecting: { label: 'Connecting', tone: 'neutral' },
};

type Clone = 'own' | 'device' | 'manual';

export function HotelDrawer({ active, onClose }: { active: boolean; onClose: () => void }) {
  const cfg = useUci('flintstone');
  const wireless = useUci('wireless');
  const leases = useLeases();
  const radios = useMemo(() => radioBands(wireless.data), [wireless.data]);
  // Without radios (or the wireless config) only Ethernet can be used.
  if (!cfg.isFetched || !wireless.isFetched) return null;
  return (
    <HotelForm
      cfg={cfg.data}
      radios={radios}
      candidates={cloneCandidates(leases.data?.dhcp_leases)}
      active={active}
      onClose={onClose}
    />
  );
}

function HotelForm({
  cfg,
  radios,
  candidates,
  active,
  onClose,
}: {
  cfg: UciConfig | undefined;
  radios: ReturnType<typeof radioBands>;
  candidates: ReturnType<typeof cloneCandidates>;
  active: boolean;
  onClose: () => void;
}) {
  const apply = useApply();
  const mode = useMode();
  const saved = useMemo(() => readHotel(cfg, radios.map((r) => r.name)), [cfg, radios]);
  const [d, setD] = useState<HotelSettings>(saved);
  const [clone, setClone] = useState<Clone>(!saved.mac ? 'own' : candidates.some((c) => c.mac === saved.mac) ? 'device' : 'manual');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const update = (p: Partial<HotelSettings>) => setD((v) => ({ ...v, ...p }));
  const errors = validateHotel(d);
  const valid = Object.keys(errors).length === 0;

  const switchMode = async () => {
    setBusy(true);
    setError(null);
    try {
      await mode.set('hotel');
      await mode.refresh();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const submit = () => {
    if (!valid) return;
    const ops = hotelOps(cfg, d);
    // Saved first (reviewed like any change), then the switch, which applies them.
    if (ops.length) void apply.start(ops, { ...PLAN, onConfirmed: () => void switchMode() });
    else void switchMode();
  };

  const radioBand = radios.find((r) => r.name === d.radio)?.band;

  return (
    <Drawer
      title={active ? 'Hotel settings' : 'Switch to hotel mode'}
      subtitle={HOTEL_HINT}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={!valid || busy || apply.busy}>
            {active ? 'Save' : 'Switch to hotel mode'}
          </Button>
        </>
      }
    >
      <FormSection title="Internet">
        <div role="radiogroup" aria-label="Hotel internet" class="grid grid-cols-2 gap-2 py-2">
          {(
            [
              ['wifi', IconWifi, 'Hotel WiFi', 'Join the hotel’s WiFi network.'],
              ['ethernet', IconEthernet, 'Ethernet', 'The room’s network jack, plugged into the WAN port.'],
            ] as [HotelUplink, typeof IconWifi, string, string][]
          ).map(([k, Icon, label, hint]) => (
            <label
              key={k}
              class={`flex cursor-pointer flex-col gap-1 rounded-md border p-3 text-sm ${d.uplink === k ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover'}`}
            >
              <input type="radio" name="hotel-uplink" class="sr-only" checked={d.uplink === k} onChange={() => update({ uplink: k })} />
              <span class="flex items-center gap-2 font-medium">
                <Icon size={16} /> {label}
              </span>
              <span class="text-xs text-muted">{hint}</span>
            </label>
          ))}
        </div>
        {d.uplink === 'wifi' && (
          <>
            <NetworkPicker radios={radios} draft={d} update={update} />
            <Field label="Network name" stacked error={errors.ssid}>
              {(id) => <input id={id} class="input" value={d.ssid} onInput={(e) => update({ ssid: e.currentTarget.value })} />}
            </Field>
            <Field
              label="Radio"
              stacked
              error={errors.radio}
              hint="Your own WiFi on this radio moves to the hotel network’s channel. On a radar-checked (DFS) channel it pauses for about a minute while connecting."
            >
              {(id) => (
                <select id={id} class="input" value={d.radio} onChange={(e) => update({ radio: e.currentTarget.value })}>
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
                <select id={id} class="input" value={d.security} onChange={(e) => update({ security: e.currentTarget.value as StaSecurity })}>
                  {(Object.keys(SECURITY_LABEL) as StaSecurity[]).map((k) => (
                    <option key={k} value={k}>
                      {SECURITY_LABEL[k]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {needsKey(d.security) && (
              <Field label="Password" stacked error={errors.key}>
                {(id) => <input id={id} type="password" class="input" value={d.key} autocomplete="off" onInput={(e) => update({ key: e.currentTarget.value })} />}
              </Field>
            )}
            {radioBand && <p class="text-xs text-muted">Joining on {BAND_LABEL[radioBand]}.</p>}
          </>
        )}
      </FormSection>

      <FormSection title="Camouflage">
        <p class="pb-2 text-xs text-muted">
          The MAC address the hotel sees. Use a device’s to take over its sign-in (or a paid pass): that device should then
          only use your WiFi, not the hotel’s.
        </p>
        <Segmented
          label="Camouflage"
          value={clone}
          onChange={(v) => {
            setClone(v);
            if (v === 'own') update({ mac: '' });
            if (v === 'device') update({ mac: candidates[0]?.mac ?? '' });
          }}
          options={[
            { value: 'own', label: 'Router’s own' },
            { value: 'device', label: 'A device’s' },
            { value: 'manual', label: 'Type one' },
          ]}
        />
        {clone === 'device' &&
          (candidates.length ? (
            <Field label="Device" stacked error={errors.mac}>
              {(id) => (
                <select id={id} class="input" value={d.mac} onChange={(e) => update({ mac: e.currentTarget.value })}>
                  {candidates.map((c) => (
                    <option key={c.mac} value={c.mac}>
                      {c.name} ({c.mac})
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : (
            <p class="py-2 text-xs text-muted">No devices connected to this router right now.</p>
          ))}
        {clone === 'manual' && (
          <Field label="MAC address" stacked error={errors.mac}>
            {(id) => (
              <input id={id} class="input font-mono" placeholder="12:34:56:78:9a:bc" value={d.mac} onInput={(e) => update({ mac: e.currentTarget.value.trim() })} />
            )}
          </Field>
        )}
      </FormSection>

      <FormSection title="Sign-in">
        <ToggleRow
          label="Login mode"
          hint="Until you have signed in on the hotel’s page, the router uses the hotel’s DNS and pauses AdGuard Home, DNS over HTTPS, Tailscale and the VPN, so the sign-in page can load. They come back by themselves once the internet works. While paused, the hotel can see which sites are looked up."
          checked={d.login}
          onChange={(login) => update({ login })}
        />
      </FormSection>
      {error && <Banner tone="bad">{error}</Banner>}
    </Drawer>
  );
}

/** Mode card rows in hotel mode. */
export function HotelDetails({ hotel, cfg }: { hotel: HotelStatus; cfg?: UciConfig }) {
  const st = STATE[hotel.state] ?? STATE.connecting;
  const status: [string, ComponentChildren] = [
    'Status',
    <span class="inline-flex items-center gap-2">
      <Dot tone={st.tone} /> {st.label}
    </span>,
  ];
  // Viewers cannot read the settings (they hold the WiFi password): status only.
  if (!cfg) return <Detail rows={[status]} />;
  const s = readHotel(cfg);
  return (
    <Detail
      rows={[
        ['Internet', s.uplink === 'wifi' ? `Hotel WiFi: ${s.ssid || '?'}` : 'Ethernet (WAN port)'],
        status,
        ['MAC address', s.mac ? <span class="font-mono">{s.mac}</span> : 'Router’s own'],
        ['Login mode', s.login ? 'On' : 'Off'],
      ]}
    />
  );
}

/** Across the top in hotel mode while the hotel's sign-in page is needed. */
export function HotelBanner() {
  const { status } = useMode();
  const hotel = status.data?.mode === 'hotel' ? status.data.hotel : null;
  if (!hotel || hotel.state !== 'login' || getSession()?.readOnly) return null;
  return (
    <div role="status" class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-warn-soft px-5 py-1.5 text-xs">
      <span class="min-w-0 flex-1">
        Sign in to the hotel’s WiFi. AdGuard and VPNs are paused until the internet works.
      </span>
      {hotel.portal && (
        <a class="inline-flex items-center gap-1 font-medium text-accent hover:underline" href={hotel.portal} target="_blank" rel="noreferrer">
          Open the sign-in page <IconExternal size={12} />
        </a>
      )}
    </div>
  );
}
