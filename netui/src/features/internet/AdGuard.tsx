// FlintStone: AdGuard Home on the router, and forcing every device's DNS
// through it (model/forceDns.ts).

import { useMemo } from 'preact/hooks';
import { useAdGuard } from '../../api/adguard';
import type { UciConfig } from '../../api/types';
import { getSession } from '../../api/ubus';
import { useApply } from '../../api/useApply';
import { forceDnsOps, readForceDns } from '../../model/forceDns';
import { useDraft } from '../../lib/useDraft';
import { IconExternal } from '../../components/icons';
import { Banner, Card, Detail, Dot, ToggleRow } from '../../components/ui';
import { SaveRow } from './Services';
import { PLAN } from './Wan';

interface Draft {
  on: boolean;
  blockEncrypted: boolean;
}

export function AdGuardCard({ firewall }: { firewall: UciConfig }) {
  const status = useAdGuard();
  const apply = useApply();
  const f = useMemo(() => readForceDns(firewall), [firewall]);
  const source = useMemo<Draft>(() => ({ on: f.on, blockEncrypted: f.blockEncrypted }), [f]);
  const { draft, dirty, reset, update } = useDraft<Draft | undefined>(source);
  const s = status.data;
  if (!s?.installed || !draft) return null;

  const admin = !getSession()?.readOnly;
  const port53 = s.dns_port === 53;
  // Forcing needs AdGuard answering on the router's port 53; turning it off is always allowed.
  const canForce = port53 || f.on || f.partial;
  const web = s.web_port ? `http://${location.hostname}:${s.web_port}/` : undefined;

  return (
    <Card
      title="AdGuard Home"
      flush
      actions={
        web && (
          <a class="inline-flex items-center gap-1 text-sm text-accent hover:underline" href={web} target="_blank" rel="noreferrer">
            Open AdGuard Home <IconExternal size={12} />
          </a>
        )
      }
    >
      <div class="px-4 pt-3">
        <Detail
          rows={[
            [
              'Status',
              <span class="inline-flex items-center gap-1.5">
                <Dot tone={s.running ? 'ok' : 'bad'} />
                {s.running ? 'Running' : 'Stopped'}
              </span>,
            ],
            ['DNS port', s.dns_port ?? 'Not set up yet'],
          ]}
        />
      </div>
      <div class="px-4 pb-1">
        <ToggleRow
          label="Force all DNS through AdGuard Home"
          hint="Every device’s DNS goes to AdGuard Home, even one set to use its own servers (like 8.8.8.8). It still gets answers, so nothing breaks; they are just filtered."
          checked={draft.on}
          disabled={!admin || (!canForce && !draft.on)}
          onChange={(on) => update({ on, blockEncrypted: on && draft.blockEncrypted })}
        />
        {draft.on && (
          <ToggleRow
            label="Block encrypted DNS"
            hint="Blocks DNS over TLS and the well-known DNS-over-HTTPS servers (Google, Cloudflare, Quad9, OpenDNS, AdGuard), so browsers and phones fall back to AdGuard Home. A phone with Private DNS set to a specific server has no internet until that is turned off."
            checked={draft.blockEncrypted}
            disabled={!admin}
            onChange={(blockEncrypted) => update({ blockEncrypted })}
          />
        )}
        <div class="space-y-2 pb-3">
          {!port53 && (
            <Banner tone="warn" role="status">
              AdGuard Home is not answering DNS on port 53{s.dns_port ? ` (it uses ${s.dns_port})` : ''}, so DNS cannot be forced to
              it yet. Set its DNS port to 53 in AdGuard Home.
            </Banner>
          )}
          {draft.on && !s.running && (
            <Banner tone="bad" role="status">
              AdGuard Home is stopped: with DNS forced to it, devices cannot look up any names.
            </Banner>
          )}
          {f.partial && !dirty && (
            <Banner tone="warn" role="status">
              A network was added since DNS was forced. Apply again to cover it too.
            </Banner>
          )}
          {draft.on && f.filtered.length > 0 && (
            <Banner tone="warn" role="status">
              Content Filtering on {f.filtered.join(', ')} hands out Cloudflare’s filtering DNS; forcing DNS sends those devices
              to AdGuard Home instead.
            </Banner>
          )}
        </div>
        <SaveRow
          dirty={dirty || (f.partial && draft.on)}
          valid={!draft.on || canForce}
          onReset={reset}
          onApply={() => void apply.start(forceDnsOps(firewall, draft.on, draft.blockEncrypted), PLAN)}
        />
      </div>
    </Card>
  );
}
