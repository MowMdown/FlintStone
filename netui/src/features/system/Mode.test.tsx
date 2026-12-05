import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { resetRouter, router } from '../../../test/fakeRouter';
import { fastDeps, renderApp } from '../../../test/renderApp';
import { seedMode } from '../../../test/fakeReads/mode';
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

  it('names the router on the local network', () => {
    expect(localName('FlintStone')).toBe('flintstone.local');
    expect(localName('My Router')).toBe('my-router.local');
    expect(localName(undefined)).toBe('flintstone.local');
  });
});
