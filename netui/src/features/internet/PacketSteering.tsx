// FlintStone: Off / On / On (all CPUs) packet steering (model/packetSteering.ts).

import { useState } from 'preact/hooks';
import type { UciConfig } from '../../api/types';
import { getSession } from '../../api/ubus';
import { useApply } from '../../api/useApply';
import { packetSteeringOps, readPacketSteering, type PacketSteering } from '../../model/packetSteering';
import { Card, Segmented } from '../../components/ui';
import { SaveRow } from './Services';
import { PLAN } from './Wan';

const LABEL: Record<PacketSteering, string> = { off: 'Off', on: 'On', all: 'On (all CPUs)' };

const HINT: Record<PacketSteering, string> = {
  off: 'The core that takes a network interrupt also handles its packets.',
  on: 'Spreads received packets over the cores, leaving out the ones that take the network interrupts.',
  all: 'Spreads received packets over every core. Can help at high speeds; check that speeds do not drop.',
};

export function PacketSteeringCard({ network }: { network: UciConfig }) {
  const apply = useApply();
  const current = readPacketSteering(network);
  const [mode, setMode] = useState<PacketSteering>(current);
  const admin = !getSession()?.readOnly;

  return (
    <Card title="Packet Steering">
      <div class="space-y-3">
        {admin ? (
          <Segmented
            label="Packet steering"
            value={mode}
            onChange={setMode}
            options={(['off', 'on', 'all'] as const).map((value) => ({ value, label: LABEL[value] }))}
          />
        ) : (
          <p>{LABEL[current]}</p>
        )}
        <p class="text-muted">{HINT[mode]}</p>
        <SaveRow
          dirty={mode !== current}
          valid
          onReset={() => setMode(current)}
          onApply={() => void apply.start(packetSteeringOps(network, mode), { ...PLAN, disruptive: true })}
        />
      </div>
    </Card>
  );
}
