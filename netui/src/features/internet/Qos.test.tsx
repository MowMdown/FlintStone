import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { resetRouter, router } from '../../../test/fakeRouter';
import { renderApp } from '../../../test/renderApp';
import type { UciGet } from '../../api/types';
import qosify from '../../../test/fixtures/flintstone/uci.get.qosify.json';
import { wrxFixtures } from '../../../test/fixtures';

vi.mock('../../api/ubus', async (orig) => (await import('../../../test/fakeRouter')).fakeUbusModule(await orig()));

const card = async () => (await screen.findByText('Smart Queues & Priorities')).closest('section, div.rounded-xl')! as HTMLElement;

describe('Smart Queues & Priorities (FlintStone, qosify)', () => {
  beforeEach(() => resetRouter({ qosify: structuredClone((qosify as UciGet).values) }));

  it('takes the place of Smart Queues and its add-on', async () => {
    renderApp('#/settings/internet');
    await card();
    expect(screen.queryByText('Smart Queues', { selector: 'h2, h3' })).toBeNull();
  });

  it('flags Smart Queues when hardware offloading is on', async () => {
    renderApp('#/settings/internet');
    const name = /Hardware acceleration is on/;
    expect(within(await card()).queryByRole('img', { name })).toBeNull();
    const fw = router.current('firewall')!;
    const d = Object.values(fw).find((x) => x['.type'] === 'defaults')!;
    resetRouter({
      qosify: structuredClone((qosify as UciGet).values),
      firewall: { ...fw, [d['.name']]: { ...d, flow_offloading: '1', flow_offloading_hw: '1' } },
    });
    renderApp('#/settings/internet');
    expect(await screen.findAllByRole('img', { name })).not.toHaveLength(0);
  });

  it('turns shaping and gaming priority on through the apply flow', async () => {
    renderApp('#/settings/internet');
    const c = await card();
    fireEvent.click(within(c).getByRole('switch', { name: 'Smart Queues' }));
    const down = within(c).getByLabelText('Download limit') as HTMLInputElement;
    fireEvent.input(down, { target: { value: '900' } });
    fireEvent.click(within(c).getByRole('switch', { name: 'Gaming first' }));
    fireEvent.click(within(c).getByRole('button', { name: /Apply/ }));
    await screen.findByRole('dialog');
    const sets = () => router.calls.filter((x) => x.object === 'uci' && x.method === 'set' && x.args.config === 'qosify');
    await waitFor(() => expect(sets().some((x) => (x.args.values as Record<string, unknown>).bandwidth_down === '900mbit')).toBe(true));
    expect(sets().some((x) => JSON.stringify(x.args.values).includes('gaming.conf'))).toBe(true);
  });

  it('offers WAN2 limits when there is a WAN2, and writes its own section', async () => {
    const network = wrxFixtures('plain').uci.network();
    network.wanb = { '.name': 'wanb', '.type': 'interface', '.anonymous': false, '.index': 99, proto: 'dhcp', device: 'usbwan' } as never;
    resetRouter({ qosify: structuredClone((qosify as UciGet).values), network });
    renderApp('#/settings/internet');
    const c = await card();
    fireEvent.click(within(c).getByRole('switch', { name: 'Smart Queues' }));
    expect(within(c).getByText('WAN2 (USB tethering)')).toBeTruthy();
    fireEvent.input(within(c).getByLabelText('Download limit'), { target: { value: '900' } });
    fireEvent.input(within(c).getByLabelText('WAN2 download limit'), { target: { value: '50' } });
    fireEvent.input(within(c).getByLabelText('WAN2 upload limit'), { target: { value: '10' } });
    fireEvent.click(within(c).getByRole('button', { name: /Apply/ }));
    await screen.findByRole('dialog');
    await waitFor(() =>
      expect(router.calls.some((x) => x.object === 'uci' && x.method === 'add' && x.args.config === 'qosify' && x.args.name === 'wanb')).toBe(true),
    );
  });
});
