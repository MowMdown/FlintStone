import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { resetRouter, router } from '../../../test/fakeRouter';
import { renderApp } from '../../../test/renderApp';
import { seedImages } from '../../../test/fakeReads/images';
import { seedUpdate } from '../../../test/fakeReads/fsUpdate';
import { seedAdGuard } from '../../../test/fakeReads/adguard';
import { buildTime } from './FsUpdate';
import { estimated, updateStep } from './UpdateScreen';

vi.mock('../../api/ubus', async (orig) => (await import('../../../test/fakeRouter')).fakeUbusModule(await orig()));

beforeEach(() => resetRouter());

const firmwareCard = async () => (await screen.findByRole('heading', { name: 'Firmware' })).closest('section, div.rounded-xl')! as HTMLElement;
const updateCalls = (method: string) => router.calls.filter((c) => c.object === 'flintstone.update' && c.method === method);

describe('FlintStone firmware updates', () => {
  it('checks GitHub for a newer build and installs it after asking', async () => {
    seedImages(router);
    seedUpdate(router);
    renderApp('#/settings/system');
    const card = await firmwareCard();
    await within(card).findByText('github.com/me/FlintStone');
    fireEvent.click(within(card).getByRole('button', { name: 'Check for Updates' }));
    await within(card).findByText(/New build:/);
    fireEvent.click(within(card).getByRole('button', { name: 'Install Update' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Install and Restart' }));
    await waitFor(() => expect(updateCalls('install')).toHaveLength(1));
    expect(updateCalls('install')[0]!.args).toEqual({ fresh: false });
    // The update screen takes over, with the download's progress.
    const screenEl = await screen.findByRole('alertdialog', { name: 'Updating' });
    expect(within(screenEl).getByText('Download').closest('li')!.getAttribute('aria-current')).toBe('step');
  });

  it('keeps settings unless unticked; a fresh install says where the router comes back', async () => {
    seedImages(router);
    seedUpdate(router, { latest: { tag: 'flint2-25.12.6-20261206-080000', size: 31_000_000, newer: true, checked: 1 } });
    renderApp('#/settings/system');
    const card = await firmwareCard();
    fireEvent.click(await within(card).findByRole('button', { name: 'Install Update' }));
    const dialog = await screen.findByRole('dialog');
    const keep = within(dialog).getByRole('checkbox', { name: 'Keep settings' }) as HTMLInputElement;
    expect(keep.checked).toBe(true);
    fireEvent.click(keep);
    expect(within(dialog).getByRole('alert').textContent).toMatch(/everything is erased.*comes back at 10\.0\.0\.1/s);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Erase and Install' }));
    await waitFor(() => expect(updateCalls('install')).toHaveLength(1));
    expect(updateCalls('install')[0]!.args).toEqual({ fresh: true });
    // Once the router installs, this page cannot follow it to its new address.
    seedUpdate(router, { state: 'installing', latest: { tag: 'flint2-25.12.6-20261206-080000', size: 31_000_000, newer: true, checked: 1 } });
    const done = await screen.findByRole('alertdialog', { name: 'Fresh install' }, { timeout: 5000 });
    expect(within(done).getByRole('link').getAttribute('href')).toBe('http://10.0.0.1/');
  });

  it('shows the download progress, then the check, on the update screen', async () => {
    seedImages(router);
    seedUpdate(router, {
      state: 'downloading',
      downloaded: 15_500_000,
      latest: { tag: 'flint2-25.12.6-20261206-080000', size: 31_000_000, newer: true, checked: 1 },
    });
    renderApp('#/settings/system');
    const s = await screen.findByRole('alertdialog', { name: 'Updating' });
    expect(within(s).getByText('16 MB of 31 MB')).toBeTruthy();
    expect(within(s).getByRole('meter').getAttribute('aria-valuenow')).toBe('50');
  });

  it('keeps its buttons after a failed install, and shows why it failed', async () => {
    seedImages(router);
    seedUpdate(router, {
      state: 'error',
      error: 'the download failed',
      latest: { tag: 'flint2-25.12.6-20261206-080000', size: 31_000_000, newer: true, checked: 1 },
    });
    renderApp('#/settings/system');
    const card = await firmwareCard();
    await within(card).findByText('the download failed');
    expect(within(card).getByRole('button', { name: 'Check for Updates' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Install Update' })).toBeTruthy();
  });

  it('maps the router state and restart to steps', () => {
    expect(updateStep('downloading', null)).toBe('download');
    expect(updateStep('verifying', null)).toBe('verify');
    expect(updateStep('installing', null)).toBe('install');
    expect(updateStep('installing', 'stopping')).toBe('install');
    expect(updateStep('installing', 'starting')).toBe('restart');
    expect(updateStep('installing', 'checking')).toBe('restart');
    expect(estimated('install', 0)).toBe(0);
    expect(estimated('install', 45)).toBe(0.5);
    expect(estimated('restart', 600)).toBe(0.95);
  });

  it('says when this is the newest build', async () => {
    seedImages(router);
    seedUpdate(router, {}, { newer: false, tag: 'flint2-25.12.6-20261205-120000' });
    renderApp('#/settings/system');
    const card = await firmwareCard();
    fireEvent.click(await within(card).findByRole('button', { name: 'Check for Updates' }));
    await within(card).findByText('This is the newest build.');
    expect(within(card).queryByRole('button', { name: 'Install Update' })).toBeNull();
  });

  it('explains a build without an update source', async () => {
    seedImages(router);
    seedUpdate(router, { repo: '', tag: '' });
    renderApp('#/settings/system');
    const card = await firmwareCard();
    await within(card).findByText(/no update source/);
    expect(within(card).queryByRole('button', { name: 'Check for Updates' })).toBeNull();
  });

  it('does not offer owut or sqm-scripts as add-ons on FlintStone', async () => {
    seedImages(router);
    seedUpdate(router);
    renderApp('#/settings/system');
    await screen.findByText('github.com/me/FlintStone');
    const list = await screen.findByRole('list', { name: 'Add-ons' });
    expect(within(list).queryByText('Firmware updates')).toBeNull();
    expect(within(list).queryByText('Smart Queues')).toBeNull();
    // Without AdGuard Home, ad blocking and DNS over HTTPS stay on offer.
    expect(within(list).getByText('Ad blocking')).toBeTruthy();
    expect(within(list).getByText('DNS over HTTPS')).toBeTruthy();
  });

  it('does not offer ad blocking or DNS over HTTPS next to AdGuard Home', async () => {
    seedImages(router);
    seedUpdate(router);
    seedAdGuard(router);
    renderApp('#/settings/system');
    await screen.findByText('github.com/me/FlintStone');
    const list = await screen.findByRole('list', { name: 'Add-ons' });
    await waitFor(() => expect(within(list).queryByText('Ad blocking')).toBeNull());
    expect(within(list).queryByText('DNS over HTTPS')).toBeNull();
    expect(within(list).getByText('UPnP')).toBeTruthy();
  });

  it('reads the build time from the tag', () => {
    expect(buildTime('flint2-25.12.6-20261206-080000')).toMatch(/2026/);
    expect(buildTime('')).toBeUndefined();
  });
});
