// FlintStone: the "Keep settings" choice for a firmware install, online or
// from a file. Unchecked is a fresh install (sysupgrade -n).

import { useUpdate } from '../../api/fsUpdate';
import { Banner } from '../../components/ui';

/** Where a freshly installed router answers, if its build does not say: OpenWrt's default. */
export const FRESH_ADDRESS = '192.168.1.1';

/**
 * Where a fresh install comes up: the running build's LAN address (the
 * builder's LAN_IP), on the assumption that the next build uses the same.
 */
export function useFreshAddress(): string {
  return useUpdate().status.data?.lan || FRESH_ADDRESS;
}

export function KeepSettings({ keep, onChange }: { keep: boolean; onChange: (keep: boolean) => void }) {
  const address = useFreshAddress();
  return (
    <div class="space-y-2">
      <label class="flex items-center gap-2">
        <input type="checkbox" checked={keep} onChange={(e) => onChange(e.currentTarget.checked)} />
        Keep settings
      </label>
      {!keep && (
        <Banner tone="bad" role="alert">
          Fresh install: everything is erased, including settings, passwords and SSH keys, add-ons (AdGuard Home,
          Tailscale) and the rollback copy. The router comes back at {address}, on WiFi FlintStone-XXXX (the end
          of its MAC address) with the password on its label.
        </Banner>
      )}
    </div>
  );
}

/** Shown once a fresh install is under way: this page cannot follow the router to its new address. */
export function FreshInstallScreen() {
  const address = useFreshAddress();
  return (
    <div role="alertdialog" aria-label="Fresh install" class="fixed inset-0 z-50 flex items-center justify-center bg-bg/95 p-4">
      <div class="w-full max-w-md space-y-3 text-center">
        <h2 class="text-lg font-semibold">Installing fresh</h2>
        <p class="text-muted">
          The router is erasing everything and installing the new firmware. Do not unplug it. In about 5 minutes, join
          its WiFi FlintStone-XXXX (password on the router's label) or plug in a cable, and open{' '}
          <a class="text-accent hover:underline" href={`http://${address}/`}>
            http://{address}
          </a>
          .
        </p>
      </div>
    </div>
  );
}
