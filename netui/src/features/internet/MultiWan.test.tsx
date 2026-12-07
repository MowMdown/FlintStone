import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/preact';
import { resetRouter, router } from '../../../test/fakeRouter';
import { renderApp } from '../../../test/renderApp';
import { applyReviewed } from '../../../test/applyFlow';
import { pick } from '../../../test/dom';
import type { UciGet } from '../../api/types';
import mwan3Recorded from '../../../test/fixtures/ubus/bench-v2/gateway.uci.get.mwan3.json';
import { settle } from '../../../test/settle';

vi.mock('../../api/ubus', async (orig) => (await import('../../../test/fakeRouter')).fakeUbusModule(await orig()));

const mwan3 = () => structuredClone((mwan3Recorded as UciGet).values);

const findCard = async () => (await screen.findByRole('heading', { name: /^Multi-WAN/ })).closest('section') as HTMLElement;

async function card() {
  renderApp('#/settings/internet');
  return findCard();
}

describe('multi-WAN', () => {
  beforeEach(() => {
    // The VM recording: eth0, eth2-eth4 on br-lan, WAN on eth1.
    resetRouter({ mwan3: mwan3() }, 'plain');
  });

  it('adds WAN2 on a spare port with failover, then shows both connections', async () => {
    const c = await card();
    fireEvent.click(within(c).getByRole('button', { name: 'Add WAN2' }));
    const drawer = await screen.findByRole('complementary', { name: /WAN2/ });
    pick(drawer, 'Port', 'eth4');
    fireEvent.click(within(drawer).getByRole('radio', { name: /Failover/ }));
    fireEvent.click(within(drawer).getByRole('button', { name: 'Apply Changes' }));
    await applyReviewed();
    expect(router.configs.network!.wanb).toMatchObject({ proto: 'dhcp', device: 'eth4', metric: '20' });
    expect(router.configs.network!.cfg030f15!.ports).not.toContain('eth4');
    expect(router.configs.mwan3!.wanb!.enabled).toBe('1');
    expect(router.configs.mwan3!.default_rule_v4!.use_policy).toBe('wan_wanb');
    const after = await findCard();
    expect(await within(after).findByText('WAN2 (eth4)')).toBeTruthy();
    expect(within(after).getByText('Failover')).toBeTruthy();
    expect(await within(after).findByText('No connection')).toBeTruthy();
  });

  it('FlintStone: shows a repeater on standby as Standby while WAN1 works', async () => {
    const r = router;
    r.configs.network!.wanb = { '.name': 'wanb', '.type': 'interface', '.anonymous': false, '.index': 90, proto: 'dhcp' } as never;
    r.configs.mwan3!.wanb!.enabled = '1';
    r.configs.wireless = {
      ...(r.configs.wireless ?? {}),
      wanb_sta: { '.name': 'wanb_sta', '.type': 'wifi-iface', '.anonymous': false, '.index': 9, device: 'radio0', mode: 'sta', network: 'wanb', ssid: 'Cafe', encryption: 'none', fs_standby: '1', disabled: '1' },
    } as never;
    const c = await card();
    expect(await within(c).findByText('Standby')).toBeTruthy();
    // WAN2's own card stays, and says it is waiting.
    const w2 = (await screen.findByRole('heading', { name: 'Secondary (WAN2)' })).closest('section') as HTMLElement;
    expect(within(w2).getByText('Standby')).toBeTruthy();
    expect(within(w2).getByText('Waiting for WAN1 to go down')).toBeTruthy();
    expect(within(w2).getByText(/joins “Cafe” as soon as WAN1 goes down/)).toBeTruthy();
  });

  it('FlintStone: shows standby, not a lost connection, while the repeater waits to go idle', async () => {
    const r = router;
    r.configs.network!.wanb = { '.name': 'wanb', '.type': 'interface', '.anonymous': false, '.index': 90, proto: 'dhcp' } as never;
    r.configs.mwan3!.wanb!.enabled = '1';
    r.configs.wireless = {
      ...(r.configs.wireless ?? {}),
      wanb_sta: { '.name': 'wanb_sta', '.type': 'wifi-iface', '.anonymous': false, '.index': 9, device: 'radio0', mode: 'sta', network: 'wanb', ssid: 'Cafe', encryption: 'none', fs_standby: '1' },
    } as never;
    const c = await card();
    expect(await within(c).findByText('Standby')).toBeTruthy();
    expect(within(c).queryByText('No connection')).toBeNull();
  });

  it('FlintStone: shows WAN2 in a status card like WAN1, with Edit opening the multi-WAN editor', async () => {
    const r = router;
    r.configs.network!.wanb = { '.name': 'wanb', '.type': 'interface', '.anonymous': false, '.index': 90, proto: 'dhcp', device: 'eth4' } as never;
    r.configs.mwan3!.wanb!.enabled = '1';
    const dump = r.live.ifaceDump;
    r.live.ifaceDump = () => {
      const d = dump() as { interface: unknown[] };
      d.interface.push({
        interface: 'wanb', up: true, pending: false, available: true, uptime: 125, l3_device: 'eth4', device: 'eth4', proto: 'dhcp',
        'ipv4-address': [{ address: '198.51.100.7', mask: 24 }], 'ipv6-address': [],
        route: [{ target: '0.0.0.0', mask: 0, nexthop: '198.51.100.1' }], 'dns-server': ['198.51.100.53'],
      });
      return d;
    };
    renderApp('#/settings/internet');
    const c = (await screen.findByRole('heading', { name: 'Secondary (WAN2)' })).closest('section') as HTMLElement;
    expect(await within(c).findByText('198.51.100.7')).toBeTruthy();
    expect(within(c).getByText('198.51.100.1')).toBeTruthy();
    expect(within(c).getByText('198.51.100.53')).toBeTruthy();
    expect(within(c).getByText('eth4')).toBeTruthy();
    expect(within(c).getByText('Online')).toBeTruthy();
    fireEvent.click(within(c).getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('complementary', { name: /WAN2/ })).toBeTruthy();
  });

  it('FlintStone: shows an active repeater\'s WiFi link: network, band, signal and rates', async () => {
    const r = router;
    r.configs.network!.wanb = { '.name': 'wanb', '.type': 'interface', '.anonymous': false, '.index': 90, proto: 'dhcp' } as never;
    r.configs.mwan3!.wanb!.enabled = '1';
    r.configs.wireless = {
      ...(r.configs.wireless ?? {}),
      wanb_sta: { '.name': 'wanb_sta', '.type': 'wifi-iface', '.anonymous': false, '.index': 9, device: 'radio1', mode: 'sta', network: 'wanb', ssid: 'Cafe', encryption: 'psk2' },
    } as never;
    const dump = r.live.ifaceDump;
    r.live.ifaceDump = () => {
      const d = dump() as { interface: unknown[] };
      d.interface.push({
        interface: 'wanb', up: true, pending: false, available: true, uptime: 60, l3_device: 'phy1-sta0', device: 'phy1-sta0', proto: 'dhcp',
        'ipv4-address': [{ address: '192.168.50.20', mask: 24 }], 'ipv6-address': [],
        route: [{ target: '0.0.0.0', mask: 0, nexthop: '192.168.50.1' }], 'dns-server': ['192.168.50.1'],
      });
      return d;
    };
    r.overrides.push((c) => {
      if (c.object !== 'iwinfo' || (c.args as { device?: string }).device !== 'phy1-sta0') return undefined;
      if (c.method === 'info') {
        return { phy: 'phy1', ssid: 'Cafe', bssid: '00:11:22:33:44:55', mode: 'Client', channel: 36, band: '5 GHz', htmode: 'HE80', signal: -61, encryption: { enabled: true, description: 'WPA2 PSK (CCMP)' } };
      }
      if (c.method === 'assoclist') {
        return { results: [{ mac: '00:11:22:33:44:55', signal: -60, noise: -95, inactive: 10, connected_time: 3725, rx: { rate: 864800, packets: 1 }, tx: { rate: 720600, packets: 1 } }] };
      }
      return undefined;
    });
    renderApp('#/settings/internet');
    const c = (await screen.findByRole('heading', { name: 'Secondary (WAN2)' })).closest('section') as HTMLElement;
    expect(await within(c).findByText('WiFi connection')).toBeTruthy();
    // Collapsed, with band and signal in its summary.
    expect(within(c).getByText('WiFi connection').closest('details')!.open).toBe(false);
    expect(within(c).getByText('5 GHz · -60 dBm · Good')).toBeTruthy();
    expect(within(c).getByText('5 GHz · channel 36 · WiFi 6 · 80 MHz')).toBeTruthy();
    expect(within(c).getByText('-60 dBm · Good')).toBeTruthy();
    expect(within(c).getByText('↓ 864.8 Mbps · ↑ 720.6 Mbps')).toBeTruthy();
    expect(within(c).getByText('1h 2m')).toBeTruthy();
    expect(within(c).getByText('WPA2 PSK (CCMP)')).toBeTruthy();
  });

  it('removes WAN2 and gives the port back to the LAN', async () => {
    const c = await card();
    fireEvent.click(within(c).getByRole('button', { name: 'Add WAN2' }));
    const drawer = await screen.findByRole('complementary', { name: /WAN2/ });
    pick(drawer, 'Port', 'eth4');
    fireEvent.click(within(drawer).getByRole('button', { name: 'Apply Changes' }));
    await applyReviewed();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Done' })).getByRole('button', { name: 'OK' }));
    const after = await findCard();
    fireEvent.click(await within(after).findByRole('button', { name: 'Remove WAN2' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Remove WAN2?' })).getByRole('button', { name: 'Remove' }));
    await applyReviewed();
    expect(router.configs.network!.wanb).toBeUndefined();
    expect(router.configs.network!.cfg030f15!.ports).toContain('eth4');
    expect(router.configs.mwan3!.wanb!.enabled).toBe('0');
  });
});

describe('without mwan3', () => {
  it('FlintStone: shows no card for it (installed from Add-ons)', async () => {
    resetRouter({}, 'plain');
    renderApp('#/settings/internet');
    await screen.findByRole('heading', { name: /^Primary \(WAN1\)/ });
    await settle();
    expect(screen.queryByText(/second internet connection/)).toBeNull();
  });
});
