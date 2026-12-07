import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { resetRouter, router } from '../../../test/fakeRouter';
import { fastDeps, renderApp } from '../../../test/renderApp';
import { seedMode } from '../../../test/fakeReads/mode';
import { applyReviewed } from '../../../test/applyFlow';
import { localName } from './Mode';

vi.mock('../../api/ubus', async (orig) => (await import('../../../test/fakeRouter')).fakeUbusModule(await orig()));

beforeEach(() => resetRouter());

const modeCalls = (method: string) => router.calls.filter((c) => c.object === 'flintstone.mode' && c.method === method);

describe('operating mode (FlintStone)', () => {
  it('stays out of the way without FlintStone', async () => {
    renderApp('#/settings/system');
    await screen.findByText('General');
    expect(screen.queryByRole('button', { name: /Switch to/ })).toBeNull();
    expect(screen.queryByText(/Access point mode is on/)).toBeNull();
  });

  it('switches to access point mode after saying where to find the router again', async () => {
    seedMode(router);
    renderApp('#/settings/system');
    fireEvent.click(await screen.findByRole('button', { name: 'Switch to access point' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/within 10 minutes/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Switch' }));
    await screen.findByText('Switching…');
    expect(modeCalls('set').map((c) => c.args.mode)).toEqual(['ap']);
  });

  it('asks to keep access point mode, with the time left, until Keep', async () => {
    const now = Math.floor(Date.now() / 1000);
    seedMode(router, { mode: 'ap', pending: now + 290, now, router_ip: '192.168.1.1' });
    renderApp('#/');
    const banner = (await screen.findByText(/Access point mode is on/)).closest('div')!;
    expect(banner.textContent).toMatch(/in 5 min/);
    fireEvent.click(within(banner).getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(screen.queryByText(/Access point mode is on/)).toBeNull());
    expect(modeCalls('confirm')).toHaveLength(1);
  });

  it('lets a viewer see the mode but not change it', async () => {
    const now = Math.floor(Date.now() / 1000);
    seedMode(router, { mode: 'ap', pending: now + 290, now });
    renderApp('#/settings/system', fastDeps(), { readOnly: true });
    await screen.findByText('Access point');
    expect(screen.queryByRole('button', { name: /Switch to/ })).toBeNull();
    expect(screen.queryByText(/Access point mode is on/)).toBeNull();
  });

  it('switches to hotel mode over Ethernet with a cloned MAC, saving the settings first', async () => {
    resetRouter({ flintstone: { hotel: { '.anonymous': false, '.index': 0, '.name': 'hotel', '.type': 'hotel', uplink: 'wifi', login: '1' } } });
    seedMode(router);
    renderApp('#/settings/system');
    fireEvent.click(await screen.findByRole('button', { name: 'Hotel mode' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Ethernet/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'Type one' }));
    fireEvent.input(screen.getByLabelText('MAC address'), { target: { value: '12-34-56-78-9A-BC' } });
    fireEvent.click(screen.getByRole('button', { name: 'Switch to hotel mode' }));
    await applyReviewed();
    await waitFor(() => expect(modeCalls('set').map((c) => c.args.mode)).toEqual(['hotel']));
    expect(router.configs.flintstone!.hotel).toMatchObject({ uplink: 'ethernet', macaddr: '12:34:56:78:9a:bc', login: '1' });
    expect(router.configs.flintstone!.hotel!.ssid).toBeUndefined();
  });

  it('shows the hotel sign-in banner with a link to the page, and switches back to router mode in place', async () => {
    resetRouter({ flintstone: { hotel: { '.anonymous': false, '.index': 0, '.name': 'hotel', '.type': 'hotel', uplink: 'wifi', ssid: 'Hotel Guest', login: '1' } } });
    seedMode(router, { mode: 'hotel', hotel: { state: 'login', portal: 'http://portal.example/login', since: 0 } });
    renderApp('#/settings/system');
    const link = await screen.findByRole('link', { name: /Open the sign-in page/ });
    expect(link.getAttribute('href')).toBe('http://portal.example/login');
    expect(await screen.findByText('Hotel WiFi: Hotel Guest')).toBeTruthy();
    expect(screen.getByText('Sign-in needed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to router' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/leaves the hotel’s network/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Switch' }));
    await waitFor(() => expect(modeCalls('set').map((c) => c.args.mode)).toEqual(['router']));
    await waitFor(() => expect(screen.queryByText(/Sign in to the hotel/)).toBeNull());
    expect(screen.queryByText('Switching…')).toBeNull();
  });

  it('names the router on the local network', () => {
    expect(localName('FlintStone')).toBe('flintstone.local');
    expect(localName('My Router')).toBe('my-router.local');
    expect(localName(undefined)).toBe('flintstone.local');
  });
});
