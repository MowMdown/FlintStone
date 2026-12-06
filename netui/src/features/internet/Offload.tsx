// FlintStone: Off / Software / Hardware flow offloading (model/offload.ts).

import { useMemo, useState } from 'preact/hooks';
import type { UciConfig } from '../../api/types';
import { getSession } from '../../api/ubus';
import { useApply } from '../../api/useApply';
import { hardwareBypasses, offloadOps, readOffload, type Offload } from '../../model/offload';
import { Banner, Card, Segmented } from '../../components/ui';
import { IconWarning } from '../../components/icons';
import { SaveRow } from './Services';
import { PLAN } from './Wan';

const HINT: Record<Offload, string> = {
  off: 'Every packet goes through the CPU.',
  software: 'Faster routing with less CPU. Speed limits and Smart Queues still work.',
  hardware: 'Fastest. The network chip moves traffic itself, skipping Smart Queues, speed limits and pauses.',
};

/** Yellow triangle for a setting hardware offloading skips; nothing when it is off. */
export function HwOffloadWarning({ fw }: { fw?: UciConfig }) {
  if (!fw || readOffload(fw) !== 'hardware') return null;
  const tip = 'Hardware acceleration is on, so this may not work. Switch Acceleration to Software.';
  return (
    <span class="text-warn" title={tip} aria-label={tip} role="img">
      <IconWarning size={16} />
    </span>
  );
}

export function OffloadCard({ fw, sqm, qosify }: { fw: UciConfig; sqm?: UciConfig; qosify?: UciConfig }) {
  const apply = useApply();
  const current = readOffload(fw);
  const [mode, setMode] = useState<Offload>(current);
  const skipped = useMemo(() => hardwareBypasses(fw, sqm, qosify), [fw, sqm, qosify]);
  const admin = !getSession()?.readOnly;

  return (
    <Card title="Acceleration">
      <div class="space-y-3">
        {admin ? (
          <Segmented
            label="Offloading"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'software', label: 'Software' },
              { value: 'hardware', label: 'Hardware' },
            ]}
          />
        ) : (
          <p class="capitalize">{current}</p>
        )}
        <p class="text-muted">{HINT[mode]}</p>
        {mode === 'hardware' && skipped.length > 0 && (
          <Banner tone="warn" role="status">
            In use now: {skipped.join(', ')}. Hardware offloading will skip them. Pick Software to keep them working.
          </Banner>
        )}
        <SaveRow
          dirty={mode !== current}
          valid
          onReset={() => setMode(current)}
          onApply={() => void apply.start(offloadOps(fw, mode), PLAN)}
        />
      </div>
    </Card>
  );
}
