import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { resetRouter, router } from '../../../test/fakeRouter';
import { renderApp } from '../../../test/renderApp';
import { seedImages } from '../../../test/fakeReads/images';
import { seedUpdate } from '../../../test/fakeReads/fsUpdate';
import { buildTime } from './FsUpdate';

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
  });

  it('reads the build time from the tag', () => {
    expect(buildTime('flint2-25.12.6-20261206-080000')).toMatch(/2026/);
    expect(buildTime('')).toBeUndefined();
  });
});
