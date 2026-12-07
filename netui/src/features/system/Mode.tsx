// FlintStone: switch between router, access point and hotel mode, and confirm
// a switch to access point mode (it is undone after 10 minutes otherwise).
// Hotel mode's settings and sign-in banner: Hotel.tsx.

import { useEffect, useState } from 'preact/hooks';
import { getSession } from '../../api/ubus';
import { useMode, type OperatingMode } from '../../api/mode';
import { useSystemBoard, useUci } from '../../api/queries';
import { HOTEL_HINT, HotelDetails, HotelDrawer } from './Hotel';
import { Modal } from '../../components/overlay';
import { Banner, Button, Card, Detail, Pill } from '../../components/ui';

const LABEL: Record<OperatingMode, string> = { router: 'Router', ap: 'Access point', hotel: 'Hotel' };

const HINT: Record<OperatingMode, string> = {
  router: 'This router connects to the internet and runs your network: addresses, firewall, multi-WAN.',
  ap: 'Behind your main router (like an eero): every port is a switch port, WiFi joins the same network, and devices show up on the main router.',
  hotel: HOTEL_HINT,
};

export function localName(hostname: string | undefined): string {
  return `${(hostname || 'flintstone').toLowerCase().replace(/[^a-z0-9-]/g, '-')}.local`;
}

function minutesLeft(pending: number, now: number, since: number): number {
  const left = pending - now - (Date.now() - since) / 1000;
  return Math.max(0, Math.ceil(left / 60));
}

export function ModeCard() {
  const { status, set, refresh } = useMode();
  const board = useSystemBoard();
  const [asking, setAsking] = useState<OperatingMode | null>(null);
  const [switched, setSwitched] = useState<OperatingMode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hotelOpen, setHotelOpen] = useState(false);
  const hotelCfg = useUci('flintstone', status.data?.mode === 'hotel');
  if (!status.data) return null;
  const mode = status.data.mode;
  const admin = !getSession()?.readOnly;
  const local = localName(board.data?.hostname);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await set(asking!);
      // From hotel mode the address stays the same: nothing to find again.
      if (mode !== 'hotel') setSwitched(asking);
      setAsking(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Mode"
      actions={
        admin && (
          <div class="flex flex-wrap gap-2">
            {mode !== 'ap' && (
              <Button onClick={() => setHotelOpen(true)} disabled={busy}>
                {mode === 'hotel' ? 'Hotel settings' : 'Hotel mode'}
              </Button>
            )}
            {mode === 'router' ? (
              <Button onClick={() => setAsking('ap')} disabled={busy}>
                Switch to access point
              </Button>
            ) : (
              <Button onClick={() => setAsking('router')} disabled={busy}>
                Switch to router
              </Button>
            )}
          </div>
        )
      }
    >
      <Detail rows={[['Mode', <Pill>{LABEL[mode]}</Pill>]]} />
      {mode === 'hotel' && status.data.hotel && <HotelDetails hotel={status.data.hotel} cfg={hotelCfg.data} />}
      <p class="pt-2 text-xs text-muted">{HINT[mode]}</p>
      {hotelOpen && <HotelDrawer active={mode === 'hotel'} onClose={() => setHotelOpen(false)} />}
      {asking && (
        <Modal
          title={`Switch to ${LABEL[asking].toLowerCase()} mode?`}
          onClose={() => setAsking(null)}
          locked={busy}
          footer={
            <>
              <Button onClick={() => setAsking(null)} disabled={busy}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void go()} disabled={busy}>
                Switch
              </Button>
            </>
          }
        >
          <div class="space-y-3 text-sm">
            <p class="text-muted">{HINT[asking]}</p>
            {asking === 'ap' ? (
              <>
                <p>
                  Plug any port of this router (the WAN port too) into your main router. This router then gets a new address
                  from it, so this page loses its connection.
                </p>
                <p>
                  Find it again at <span class="font-mono">http://{local}/</span>, or look for it in your main router’s app,
                  and click <b>Keep</b> within 10 minutes. Otherwise it switches back to router mode by itself.
                </p>
                <p class="text-muted">
                  Multi-WAN, the firewall, port forwarding, DHCP reservations and per-device limits stop while in access
                  point mode; their settings come back with router mode.
                </p>
              </>
            ) : mode === 'hotel' ? (
              <p>
                The router leaves the hotel’s network and its WAN goes back to how it was. AdGuard, VPNs and Multi-WAN come
                back too. This page stays where it is.
              </p>
            ) : (
              <p>
                Router mode comes back with the settings it had. Unplug the main router from the LAN ports first (the internet
                goes into the WAN port), then open{' '}
                <span class="font-mono">http://{status.data.router_ip ?? '192.168.1.1'}/</span>.
              </p>
            )}
            {error && <Banner tone="bad">{error}</Banner>}
          </div>
        </Modal>
      )}
      {switched && (
        <Modal title="Switching…" onClose={() => setSwitched(null)} locked>
          <div class="space-y-3 text-sm">
            {switched === 'ap' ? (
              <p>
                Open <a class="font-mono text-accent hover:underline" href={`http://${local}/`}>http://{local}/</a> in a
                minute (or find this router’s address in your main router’s app) and click <b>Keep</b>.
              </p>
            ) : (
              <p>
                Open{' '}
                <a class="font-mono text-accent hover:underline" href={`http://${status.data.router_ip ?? '192.168.1.1'}/`}>
                  http://{status.data.router_ip ?? '192.168.1.1'}/
                </a>{' '}
                in a minute.
              </p>
            )}
          </div>
        </Modal>
      )}
    </Card>
  );
}

/** Across the top while a switch to access point mode waits for Keep. */
export function ModeBanner() {
  const { status, confirm, set } = useMode();
  const [since, setSince] = useState(Date.now());
  const [, tick] = useState(0);
  const [busy, setBusy] = useState(false);
  const pending = status.data?.pending;
  useEffect(() => setSince(Date.now()), [status.dataUpdatedAt]);
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => tick((n) => n + 1), 10_000);
    return () => clearInterval(t);
  }, [pending]);
  if (!pending || getSession()?.readOnly) return null;
  const left = minutesLeft(pending, status.data!.now, since);
  const run = (f: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await f();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="status" class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-accent-soft px-5 py-1.5 text-xs">
      <span class="min-w-0 flex-1">
        Access point mode is on. Keep it? Otherwise this router goes back to router mode in {left} min.
      </span>
      <button type="button" class="text-muted hover:underline" disabled={busy} onClick={run(() => set('router'))}>
        Switch back now
      </button>
      <button type="button" class="font-medium text-accent hover:underline" disabled={busy} onClick={run(confirm)}>
        Keep
      </button>
    </div>
  );
}
