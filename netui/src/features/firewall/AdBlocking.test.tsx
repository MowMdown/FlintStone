import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { seedFreeSpace } from '../../../test/fakeReads/packages';
import { resetRouter, router } from '../../../test/fakeRouter';
import { renderApp } from '../../../test/renderApp';
import { applyReviewed } from '../../../test/applyFlow';
import { type } from '../../../test/dom';
import type { UciGet } from '../../api/types';
import recorded from '../../../test/fixtures/ubus/bench-v2/gateway.uci.get.adblock-fast.json';
import { settle } from '../../../test/settle';

vi.mock('../../api/ubus', async (orig) => (await import('../../../test/fakeRouter')).fakeUbusModule(await orig()));

const adblock = () => structuredClone((recorded as UciGet).values);

async function card(session?: { readOnly: boolean }) {
  renderApp('#/settings/security', undefined, session);
  fireEvent.click(await screen.findByRole('tab', { name: 'Ad Blocking & Filtering' }));
  return (await screen.findByRole('heading', { name: /^Ad blocking/ })).closest('section') as HTMLElement;
}

describe('ad blocking', () => {
  beforeEach(() => {
    resetRouter({ 'adblock-fast': adblock() });
  });

  it('turns blocking on with the suggested list, then downloads it after the apply', async () => {
    const c = await card();
    expect(await within(c).findByText('Off')).toBeTruthy();
    fireEvent.click(within(c).getByRole('switch', { name: 'Block ads and trackers' }));
    const lists = within(c).getByRole('group', { name: 'Block lists' });
    expect((within(lists).getByRole('checkbox', { name: /Hagezi - Pro/ }) as HTMLInputElement).checked).toBe(true);
    type(c, 'Never block', 'shop.example.com');
    fireEvent.click(within(c).getByRole('button', { name: 'Apply Changes' }));
    await applyReviewed();
    const cfg = router.configs['adblock-fast']!;
    expect(cfg.config).toMatchObject({ enabled: '1', allowed_domain: ['cdn.jsdelivr.net', 'shop.example.com'] });
    expect(Object.values(cfg).find((s) => s.name === 'Hagezi - Pro')!.enabled).toBe('1');
    expect(router.calls.some((x) => x.object === 'netui.services' && x.method === 'adblock_apply')).toBe(true);
    expect(await screen.findByText(/Blocking 227,848 domains/, {}, { timeout: 8000 })).toBeTruthy();
  }, 12_000);

  it('does not accept a bad domain', async () => {
    const c = await card();
    fireEvent.click(await within(c).findByRole('switch', { name: 'Block ads and trackers' }));
    type(c, 'Also block', 'not a domain!');
    expect(within(c).getByText(/is not a domain name/)).toBeTruthy();
    expect((within(c).getByRole('button', { name: 'Apply Changes' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('without adblock-fast', () => {
  it('FlintStone: shows no card for it, installs from Add-ons, then shows the settings', async () => {
    resetRouter();
    renderApp('#/settings/security');
    fireEvent.click(await screen.findByRole('tab', { name: 'Ad Blocking & Filtering' }));
    await settle();
    expect(screen.queryByRole('heading', { name: /^Ad blocking/ })).toBeNull();
    window.location.hash = '#/settings/system';
    const list = await screen.findByRole('list', { name: 'Add-ons' });
    fireEvent.click(within(list).getByRole('button', { name: 'Install Ad blocking' }));
    const dialog = await screen.findByRole('dialog', { name: 'Install Ad blocking?' });
    await waitFor(() => expect(dialog.textContent).toMatch(/Needs about 1 MB of storage; 51 MB free/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Install' }));
    expect(await within(dialog).findByText('Ad blocking is installed.', {}, { timeout: 8000 })).toBeTruthy();
    expect(router.calls).toContainEqual(expect.objectContaining({ object: 'netui.packages', method: 'install', args: { addon: 'adblock' } }));
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1)!);
    // The card shows up with its settings once the package is there.
    window.location.hash = '#/settings/security';
    fireEvent.click(await screen.findByRole('tab', { name: 'Ad Blocking & Filtering' }));
    expect(await screen.findByRole('switch', { name: 'Block ads and trackers' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /^Ad blocking/ }).textContent).not.toMatch(/Not installed/);
  }, 12_000);

  it('says up front when the router has no room for it', async () => {
    resetRouter();
    seedFreeSpace(router, '', 1536);
    renderApp('#/settings/system');
    const list = await screen.findByRole('list', { name: 'Add-ons' });
    fireEvent.click(within(list).getByRole('button', { name: 'Install Ad blocking' }));
    const dialog = await screen.findByRole('dialog', { name: 'Install Ad blocking?' });
    expect((await within(dialog).findByRole('alert')).textContent).toMatch(/Not enough storage: Ad blocking needs about 1 MB plus 1 MB to spare, and this router has 1.5 MB free/);
    expect((within(dialog).getByRole('button', { name: 'Install' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers no install to a read-only user', async () => {
    resetRouter();
    renderApp('#/settings/system', undefined, { readOnly: true });
    const list = await screen.findByRole('list', { name: 'Add-ons' });
    expect(within(list).queryByRole('button', { name: 'Install Ad blocking' })).toBeNull();
  });
});
