#!/usr/bin/env bash
set -euo pipefail

# Reproducible Debian Stable Live ISO builder blueprint for nOS Linux (Phase 4)
# Runs inside ephemeral GitHub Actions runners — never sign release ISOs on dev laptops.

ARCH="${NOS_ARCH:-amd64}"
DISTRO_SUITE="${NOS_DEBIAN_SUITE:-bookworm}"
WORK_DIR="${NOS_ISO_WORK_DIR:-$(pwd)/build/iso-${ARCH}}"
OUT_DIR="${NOS_ISO_OUT_DIR:-$(pwd)/build/out}"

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

mkdir -p config/package-lists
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
curl
ca-certificates
EOF

echo "Blueprint configured in ${WORK_DIR}. Run 'sudo lb build' on a privileged runner to emit ISO."
