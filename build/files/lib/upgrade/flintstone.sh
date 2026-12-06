# FlintStone layers over a firmware upgrade. sysupgrade sources this file and
# runs the hook while it gathers the files to keep, after the new image passed
# its checks ($IMAGE is the image, copied to /tmp).
#
#   apps    AdGuard Home's data in /opt: kept over an upgrade, left out of
#           settings backups (sysupgrade -b, -l). The programs are not kept:
#           the router downloads the new build's after the upgrade
#           (/usr/libexec/flintstone/apps). Settings are in
#           keep.d/flintstone-apps, so backups have them.
#   images  the image being installed becomes "current", the one it replaces
#           "previous" (/usr/libexec/flintstone/images), for rollback.
#   packages  packages added since the running image was installed (apk add,
#           netui add-ons): listed in /etc/flintstone/user-packages, which
#           /usr/libexec/flintstone/packages installs again after the upgrade.

flintstone_upgrade_files() {
	[ -z "$CONF_BACKUP" ] && [ "$CONF_BACKUP_LIST" != 1 ] || return 0
	[ -n "$IMAGE" ] && [ -f "$IMAGE" ] && /usr/libexec/flintstone/images rotate "$IMAGE"
	# Not the programs or AdGuard's filter lists (both downloaded again):
	# kept files go through RAM at the first boot.
	find /opt/adguardhome/ /opt/flintstone/ \( -type f -o -type l \) \
		! -path /opt/adguardhome/AdGuardHome ! -path '/opt/adguardhome/data/filters/*' \
		2>/dev/null >>"$1"
	/usr/libexec/flintstone/packages save && echo /etc/flintstone/user-packages >>"$1"
	return 0
}

sysupgrade_init_conffiles="$sysupgrade_init_conffiles flintstone_upgrade_files"
