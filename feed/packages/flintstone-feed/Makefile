# FlintStone's own package feed: its signing key and its line in apk's
# repository list. The firmware ships the same two files; this package lets
# the feed update them (a new key, a new address) like any other package.
include $(TOPDIR)/rules.mk

PKG_NAME:=flintstone-feed
PKG_VERSION:=1
PKG_RELEASE:=1
PKG_LICENSE:=MIT

include $(INCLUDE_DIR)/package.mk

# Set by feed/build.sh.
FEED_URL ?= https://mowmdown.github.io/FlintStone/25.12
FLINTSTONE_SRC ?= /src

define Package/flintstone-feed
  SECTION:=base
  CATEGORY:=Base system
  TITLE:=FlintStone package feed and its signing key
endef

define Package/flintstone-feed/description
 Lets apk install and update FlintStone's own packages.
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
endef

define Build/Compile
endef

define Package/flintstone-feed/install
	$(INSTALL_DIR) $(1)/etc/apk/keys $(1)/etc/apk/repositories.d
	$(INSTALL_DATA) $(FLINTSTONE_SRC)/build/files/etc/apk/keys/flintstone-feed.pem $(1)/etc/apk/keys/
	echo "@flintstone $(FEED_URL)/$(ARCH_PACKAGES)/packages.adb" >$(1)/etc/apk/repositories.d/flintstone.list
endef

$(eval $(call BuildPackage,flintstone-feed))
