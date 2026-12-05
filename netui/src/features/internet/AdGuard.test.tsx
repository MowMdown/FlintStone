import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { resetRouter, router } from '../../../test/fakeRouter';
import { renderApp } from '../../../test/renderApp';
import { seedAdGuard } from '../../../test/fakeReads/adguard';

vi.mock('../../api/ubus', async (orig) => (await import('../../../test/fakeRouter')).fakeUbusModule(await orig()));

beforeEach(() => resetRouter());

const card = async () => (await screen.findByText('AdGuard Home')).closest('section, div.rounded-xl')! as HTMLElement;

describe('AdGuard Home (FlintStone)', () => {
  it('is not shown without AdGuard Home', async () => {
    renderApp('#/settings/internet');
    await screen.findByText('Advanced');
    expect(screen.queryByText('AdGuard Home')).toBeNull();
  });

  it('forces DNS through it, with encrypted DNS blocked, via the apply flow', async () => {
    seedAdGuard(router);
    renderApp('#/settings/internet');
    const c = await card();
    expect(within(c).getByRole('link', { name: /Open AdGuard Home/ }).getAttribute('href')).toMatch(/:3000\/$/);
    fireEvent.click(within(c).getByRole('switch', { name: 'Force all DNS through AdGuard Home' }));
    fireEvent.click(await within(c).findByRole('switch', { name: 'Block encrypted DNS' }));
    fireEvent.click(within(c).getByRole('button', { name: /Apply/ }));
    await screen.findByRole('dialog');
    const staged = () => router.calls.filter((x) => x.object === 'uci' && x.method === 'add' && x.args.config === 'firewall').map((x) => x.args.name);
    await waitFor(() => expect(staged()).toEqual(expect.arrayContaining(['fs_dns_lan', 'fs_dot_lan', 'fs_doh_lan'])));
  });

  it('will not force DNS while AdGuard Home is not on port 53', async () => {
    seedAdGuard(router, { dns_port: 5353 });
    renderApp('#/settings/internet');
    const c = await card();
    expect(within(c).getByText(/not answering DNS on port 53 \(it uses 5353\)/)).toBeTruthy();
    expect((within(c).getByRole('switch', { name: 'Force all DNS through AdGuard Home' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
