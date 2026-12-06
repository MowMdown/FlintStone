import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { resetRouter, router } from '../../../test/fakeRouter';
import { fastDeps, renderApp } from '../../../test/renderApp';
import { seedImages } from '../../../test/fakeReads/images';

vi.mock('../../api/ubus', async (orig) => (await import('../../../test/fakeRouter')).fakeUbusModule(await orig()));

beforeEach(() => resetRouter());

const imageCalls = (method: string) => router.calls.filter((c) => c.object === 'flintstone.images' && c.method === method);

describe('OS images (FlintStone)', () => {
  it('stays out of the way without FlintStone', async () => {
    renderApp('#/settings/system');
    await screen.findByText('General');
    expect(screen.queryByText('OS images')).toBeNull();
  });

  it('shows the installed and previous image and rolls back after asking', async () => {
    seedImages(router);
    renderApp('#/settings/system');
    const card = (await screen.findByText('OS images')).closest('section, div.rounded-xl')! as HTMLElement;
    expect(within(card).getByText(/OpenWrt 25\.12\.4/)).toBeTruthy();
    // The release name alone: it already names the OpenWrt version.
    expect(within(card).getByText('FlintStone test')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Roll back' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Roll back' }));
    await waitFor(() => expect(imageCalls('rollback')).toHaveLength(1));
    expect(await screen.findByText('Rolling back…')).toBeTruthy();
  });

  it('offers no rollback before there is a previous image, and asks for the installed one when none is stored', async () => {
    seedImages(router, { current: null, previous: null });
    renderApp('#/settings/system');
    const card = (await screen.findByText('OS images')).closest('section, div.rounded-xl')! as HTMLElement;
    expect(within(card).queryByRole('button', { name: 'Roll back' })).toBeNull();
    expect(within(card).getByText(/Store the installed image/)).toBeTruthy();
  });

  it('names the running OpenWrt version when the build has no FlintStone release name', async () => {
    seedImages(router, { running: { version: '25.12.5', revision: 'r1', flintstone: '' } as never });
    renderApp('#/settings/system');
    const card = (await screen.findByText('OS images')).closest('section, div.rounded-xl')! as HTMLElement;
    expect(within(card).getByText('OpenWrt 25.12.5')).toBeTruthy();
  });

  it('asks to keep a new version, with the time left, until Keep', async () => {
    seedImages(router, { pending: { seconds_left: 840 } });
    renderApp('#/');
    const banner = (await screen.findByText(/New firmware installed/)).closest('div')!;
    expect(banner.textContent).toMatch(/in 14 min/);
    fireEvent.click(within(banner).getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(screen.queryByText(/New firmware installed/)).toBeNull());
    expect(imageCalls('confirm')).toHaveLength(1);
  });

  it('lets a viewer see the images but not roll back', async () => {
    seedImages(router, { pending: { seconds_left: 600 } });
    renderApp('#/settings/system', fastDeps(), { readOnly: true });
    const card = (await screen.findByText('OS images')).closest('section, div.rounded-xl')! as HTMLElement;
    expect(within(card).queryByRole('button', { name: 'Roll back' })).toBeNull();
    expect(screen.queryByText(/New firmware installed/)).toBeNull();
  });

  it('shows packages being put back after an upgrade, and those that failed', async () => {
    seedImages(router, { packages: { waiting: ['iperf3', 'adblock-fast'], failed: [], running: true } });
    renderApp('#/settings/system');
    expect((await screen.findByText(/Putting back packages added before the upgrade: iperf3, adblock-fast/)).textContent).toMatch(/Installing/);
  });

  it('lists packages that could not be put back', async () => {
    seedImages(router, { packages: { waiting: [], failed: ['broken-pkg'], running: false } });
    renderApp('#/settings/system');
    await screen.findByText(/Could not put back after the upgrade: broken-pkg/);
  });
});
