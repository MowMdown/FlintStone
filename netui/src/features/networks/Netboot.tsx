// FlintStone: network boot into netboot.xyz (model/netboot.ts).

import { useMemo } from 'preact/hooks';
import type { UciConfig } from '../../api/types';
import { useNetboot } from '../../api/netboot';
import { getSession } from '../../api/ubus';
import { useApply } from '../../api/useApply';
import { LOADERS, netbootOps, readNetboot } from '../../model/netboot';
import { useDraft } from '../../lib/useDraft';
import { Banner, Card, ToggleRow } from '../../components/ui';
import { SaveRow } from '../internet/Services';

const PLAN = { returnTo: '/settings/networks' };

export function NetbootCard({ dhcp }: { dhcp: UciConfig }) {
  const apply = useApply();
  const status = useNetboot();
  const files = status.data?.files ?? [];
  const dir = status.data?.dir ?? '';
  const nb = useMemo(() => readNetboot(dhcp, dir), [dhcp, dir]);
  const source = useMemo(() => ({ on: nb.on }), [nb.on]);
  const { draft, dirty, reset, update } = useDraft(source);
  if (!status.data || !files.length || !draft) return null;
  const admin = !getSession()?.readOnly;

  return (
    <Card title="Network Boot">
      <ToggleRow
        label="Boot computers into netboot.xyz"
        hint="Computers set to boot from the network (PXE) get netboot.xyz's menu: installers for Linux, Windows tools, rescue disks and more, loaded from the internet."
        checked={draft.on}
        disabled={!admin}
        onChange={(on) => update({ on })}
      />
      <p class="pb-2 text-xs text-muted">
        For {LOADERS.filter((l) => files.includes(l.file)).map((l) => l.label).join(', ')}. Secure Boot must be off.
      </p>
      {nb.otherTftp && (
        <div class="pb-2">
          <Banner tone="warn">The router already serves files from {nb.otherTftp} over TFTP. Turning this on replaces that.</Banner>
        </div>
      )}
      <SaveRow dirty={dirty} valid onReset={reset} onApply={() => void apply.start(netbootOps(dhcp, draft.on, dir, files), PLAN)} />
    </Card>
  );
}
