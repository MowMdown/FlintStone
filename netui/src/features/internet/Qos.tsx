// FlintStone: Smart Queues & Priorities (qosify), in place of netui's
// sqm-scripts card where qosify is installed (model/qos.ts).

import { useMemo } from 'preact/hooks';
import type { UciConfig } from '../../api/types';
import { getSession } from '../../api/ubus';
import { useApply } from '../../api/useApply';
import { qosDraft, qosOps, readQos, validateQos, type Category, type QosDraft } from '../../model/qos';
import { useDraft } from '../../lib/useDraft';
import { Card, Field, ToggleRow } from '../../components/ui';
import { SaveRow } from './Services';
import { PLAN } from './Wan';
import { HwOffloadWarning } from './Offload';

const CATEGORY_TEXT: Record<Category, { label: string; hint: string }> = {
  gaming: { label: 'Gaming first', hint: 'Xbox, PlayStation and Steam online play go ahead of everything else.' },
  calls: { label: 'Video calls first', hint: 'Zoom, Teams, Google Meet and FaceTime go ahead of everything else.' },
};

/** `wan2`: what WAN2 is (multi-WAN), when there is one. */
export function QosCard({ cfg, wan2, fw }: { cfg: UciConfig; wan2?: string; fw?: UciConfig }) {
  const apply = useApply();
  const q = useMemo(() => readQos(cfg), [cfg]);
  const source = useMemo(() => qosDraft(q), [q]);
  const { draft, dirty, reset, update } = useDraft<QosDraft>(source);
  if (!draft) return null;
  const errors = validateQos(draft, !!wan2);
  const admin = !getSession()?.readOnly;
  const speed = (key: 'down' | 'up' | 'down2' | 'up2', label: string) => (
    <Field label={label} stacked error={errors[key]}>
      {(id) => (
        <div class="flex items-center gap-2">
          <input id={id} class="input" inputMode="decimal" value={draft[key]} disabled={!admin} onInput={(e) => update({ [key]: e.currentTarget.value.trim() })} />
          <span class="text-xs text-muted">Mbps</span>
        </div>
      )}
    </Field>
  );

  return (
    <Card title="Smart Queues & Priorities">
      <ToggleRow
        label="Smart Queues"
        badge={<HwOffloadWarning fw={fw} />}
        hint="Keeps latency low while the line is busy by shaping traffic just below its speed. Set the limits to about 90% of a measured speed test. Small-packet traffic (games, voice, DNS) automatically goes ahead of big downloads."
        checked={draft.enabled}
        disabled={!admin}
        onChange={(enabled) => update({ enabled })}
      />
      {draft.enabled && (
        <>
          <div class="grid grid-cols-2 gap-3">
            {speed('down', 'Download limit')}
            {speed('up', 'Upload limit')}
          </div>
          {(Object.keys(CATEGORY_TEXT) as Category[]).map((c) => (
            <ToggleRow
              key={c}
              label={CATEGORY_TEXT[c].label}
              hint={CATEGORY_TEXT[c].hint}
              checked={draft.categories[c]}
              disabled={!admin}
              onChange={(on) => update({ categories: { ...draft.categories, [c]: on } })}
            />
          ))}
          {wan2 ? (
            <>
              <p class="pt-2 text-xs font-medium">WAN2 ({wan2})</p>
              <div class="grid grid-cols-2 gap-3">
                {speed('down2', 'WAN2 download limit')}
                {speed('up2', 'WAN2 upload limit')}
              </div>
              <p class="pb-2 text-xs text-muted">Leave WAN2’s limits empty to leave it unshaped. Priorities apply to both.</p>
            </>
          ) : (
            <p class="pb-2 text-xs text-muted">Shapes the internet connection. A second one (Multi-WAN) gets its own limits here.</p>
          )}
        </>
      )}
      <SaveRow dirty={dirty} valid={Object.keys(errors).length === 0} onReset={reset} onApply={() => void apply.start(qosOps(draft, cfg, !!wan2), PLAN)} />
    </Card>
  );
}
