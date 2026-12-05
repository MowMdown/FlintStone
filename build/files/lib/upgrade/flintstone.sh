# FlintStone layers over a firmware upgrade. sysupgrade sources this file and
# runs the hook while it gathers the files to keep, after the new image passed
# its checks ($IMAGE is the image, copied to /tmp).
#
#   apps    AdGuard Home and Tailscale programs and data in /opt: kept over
#           an upgrade, left out of settings backups (sysupgrade -b, -l).
#           Their settings are in keep.d/flintstone-apps, so backups have them.
#   images  the image being installed becomes "current", the one it replaces
#           "previous" (/usr/libexec/flintstone/images), for rollback.

flintstone_upgrade_files() {
	[ -z "$CONF_BACKUP" ] && [ "$CONF_BACKUP_LIST" != 1 ] || return 0
	[ -n "$IMAGE" ] && [ -f "$IMAGE" ] && /usr/libexec/flintstone/images rotate "$IMAGE"
	find /opt/adguardhome/ /opt/tailscale/ /opt/flintstone/ \
		/lib/upgrade/flintstone.sh /lib/upgrade/keep.d/flintstone-apps \
		\( -type f -o -type l \) 2>/dev/null >>"$1"
	return 0
}

sysupgrade_init_conffiles="$sysupgrade_init_conffiles flintstone_upgrade_files"
