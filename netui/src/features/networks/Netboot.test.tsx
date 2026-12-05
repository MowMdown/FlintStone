import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { resetRouter, router } from '../../../test/fakeRouter';
import { renderApp } from '../../../test/renderApp';
import { applyReviewed } from '../../../test/applyFlow';
import { seedNetboot } from '../../../test/fakeReads/netboot';
import { sectionsOfType } from '../../api/uci';

vi.mock('../../api/ubus', async (orig) => (await import('../../../test/fakeRouter')).fakeUbusModule(await orig()));

beforeEach(() => resetRouter());

describe('Network Boot (FlintStone)', () => {
  it('is hidden without the FlintStone plugin', async () => {
    renderApp('#/settings/networks');
    await screen.findAllByText(/Guest|LAN/i);
    expect(screen.queryByText('Network Boot')).toBeNull();
  });

  it('turns on netboot.xyz through the apply flow', async () => {
    seedNetboot(router);
    renderApp('#/settings/networks');
    const card = (await screen.findByText('Network Boot')).closest('section, div.rounded-xl')! as HTMLElement;
    fireEvent.click(within(card).getByRole('switch', { name: 'Boot computers into netboot.xyz' }));
    fireEvent.click(within(card).getByRole('button', { name: /Apply/ }));
    await applyReviewed();
    await waitFor(() => expect(sectionsOfType(router.configs.dhcp!, 'boot')).toHaveLength(3));
    expect(sectionsOfType(router.configs.dhcp!, 'dnsmasq')[0]).toMatchObject({ enable_tftp: '1', tftp_root: '/usr/share/flintstone/netboot' });
  });
});
