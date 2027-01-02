#!/usr/bin/env bash
set -euo pipefail

# Reproducible Debian Stable Live ISO builder blueprint for nOS Linux (Phase 4)
# Runs inside ephemeral GitHub Actions runners — never sign release ISOs on dev laptops.

ARCH="${NOS_ARCH:-amd64}"
DISTRO_SUITE="${NOS_DEBIAN_SUITE:-bookworm}"
REPO_ROOT="$(pwd)"
WORK_DIR="${NOS_ISO_WORK_DIR:-${REPO_ROOT}/build/iso-${ARCH}}"
OUT_DIR="${NOS_ISO_OUT_DIR:-${REPO_ROOT}/build/out}"

mkdir -p "$WORK_DIR" "$OUT_DIR"

echo "=== nOS Linux ISO Blueprint ==="
echo "Arch:   ${ARCH}"
echo "Suite:  ${DISTRO_SUITE}"
echo "Work:   ${WORK_DIR}"
echo "Output: ${OUT_DIR}"

if ! command -v lb >/dev/null 2>&1; then
  echo "ERROR: 'live-build' (lb) is not installed. Run on Debian/Ubuntu CI with:"
  echo "  sudo apt-get install -y live-build squashfs-tools xorriso"
  exit 1
fi

# Build static-friendly C11 HAL & PTY daemon before staging chroot overlay
if [ -d "${REPO_ROOT}/native/nos-hald" ]; then
  make -C "${REPO_ROOT}/native/nos-hald" clean all test
fi

cd "$WORK_DIR"

lb config \
  --architectures "$ARCH" \
  --distribution "$DISTRO_SUITE" \
  --archive-areas "main contrib non-free-firmware" \
  --bootappend-live "boot=live components quiet splash locales=en_US.UTF-8 timezone=Asia/Kathmandu" \
  --debian-installer none \
  --iso-application "nOS Linux" \
  --iso-publisher "hypertechlimited" \
  --iso-volume "NOS_${ARCH^^}"

mkdir -p config/package-lists \
  config/includes.chroot/usr/bin \
  config/includes.chroot/usr/share/wayland-sessions \
  config/includes.chroot/usr/share/nos/labwc \
  config/includes.chroot/opt/nos

# Stage C11 HAL daemon & Wayland session files into ISO chroot
install -m 0755 "${REPO_ROOT}/native/nos-hald/nos-hald" config/includes.chroot/usr/bin/nos-hald
install -m 0755 "${REPO_ROOT}/packaging/linux-session/bin/nos-session" config/includes.chroot/usr/bin/nos-session
install -m 0644 "${REPO_ROOT}/packaging/linux-session/nos-session.desktop" config/includes.chroot/usr/share/wayland-sessions/nos-session.desktop
install -m 0644 "${REPO_ROOT}/packaging/linux-session/labwc/rc.xml" config/includes.chroot/usr/share/nos/labwc/rc.xml
install -m 0755 "${REPO_ROOT}/packaging/linux-session/labwc/autostart" config/includes.chroot/usr/share/nos/labwc/autostart

cat <<'EOF' > config/package-lists/nos.list.chroot
labwc
wayland-protocols
seatd
polkitd
network-manager
pipewire
pipewire-pulse
wireplumber
udisks2
upower
libwebkit2gtk-4.1-0
libgtk-3-0
flatpak
calamares
fonts-noto-core
nodejs
curl
ca-certificates
EOF

echo "Blueprint configured in ${WORK_DIR} with C11 nos-hald + Wayland session staged. Run 'sudo lb build' on a privileged runner to emit ISO."
