import { useState } from 'preact/hooks';
import { usePackages } from '../api/packages';
import type { AddonKey } from '../api/types';
import { getSession } from '../api/ubus';
import { ADDONS } from '../model/addons';
import { useImages } from '../api/images';
import { useAdGuard } from '../api/adguard';
import { AddonDialog } from './AddonDialog';
import { Button, Pill, Spinner } from './ui';

/** Never offered for removal: netui would break (mesh) or lose its updates. */
const KEEP: AddonKey[] = ['mesh', 'https'];

/**
 * Every optional feature and whether its package is installed, with Install
 * and Remove. `only` limits the list (access points need just a few).
 */
export function AddonsList({ mac, where, only }: { mac?: string; where?: string; only?: AddonKey[] }) {
  const status = usePackages(mac);
  const flintstone = !!useImages().status.data?.running.flintstone;
  const adguard = !!useAdGuard().data?.installed;
  const [open, setOpen] = useState<{ addon: AddonKey; action: 'install' | 'remove' } | null>(null);
  const readOnly = !!getSession()?.readOnly;
  if (status.error)
    return (
      <p class="text-muted">
        {readOnly && mac
          ? 'Your account is read-only, so it cannot ask the access point which add-ons it has.'
          : "Add-ons cannot be managed here: this router's netui is older than this page."}
      </p>
    );
  if (!status.data) return <Spinner />;
  // FlintStone (this router, not an access point): firmware updates come from
  // its own builds and Smart Queues from qosify, so owut and sqm-scripts are
  // not offered, and Tailscale is built in (/opt), not an add-on. With AdGuard
  // Home, which filters and encrypts DNS itself, ad blocking and DNS over
  // HTTPS are not offered either (only removed, if there).
  const hidden: AddonKey[] = flintstone && !mac ? ['firmware', 'sqm', 'tailscale'] : [];
  const replaced: AddonKey[] = flintstone && !mac && adguard ? ['adblock', 'doh'] : [];
  const keys = (only ?? (Object.keys(ADDONS) as AddonKey[])).filter(
    (k) => status.data!.addons[k] && !hidden.includes(k) && !(replaced.includes(k) && !status.data!.addons[k]!.installed),
  );
  return (
    <>
      <ul class="divide-y divide-line" aria-label="Add-ons">
        {keys.map((k) => {
          const installed = status.data!.addons[k]!.installed;
          return (
            <li key={k} class="flex items-center gap-3 py-2">
              <div class="min-w-0 flex-1">
                <div>{ADDONS[k].label}</div>
                <div class="text-xs text-muted">{ADDONS[k].description}</div>
              </div>
              {installed ? (
                <>
                  <Pill tone="ok">Installed</Pill>
                  {!readOnly && !KEEP.includes(k) && (
                    <Button onClick={() => setOpen({ addon: k, action: 'remove' })} aria-label={`Remove ${ADDONS[k].label}`}>
                      Remove
                    </Button>
                  )}
                </>
              ) : (
                !readOnly && (
                  <Button onClick={() => setOpen({ addon: k, action: 'install' })} aria-label={`Install ${ADDONS[k].label}`}>
                    Install
                  </Button>
                )
              )}
            </li>
          );
        })}
      </ul>
      {open && <AddonDialog addon={open.addon} action={open.action} mac={mac} where={where} onClose={() => setOpen(null)} />}
    </>
  );
}
