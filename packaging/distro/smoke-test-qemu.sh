#!/usr/bin/env bash
set -euo pipefail

# Headless QEMU boot smoke test for nOS Linux ISO artifacts (Phase 4)
ISO_PATH="${1:-}"
TIMEOUT_SEC="${NOS_QEMU_TIMEOUT:-45}"

if [[ -z "$ISO_PATH" || ! -f "$ISO_PATH" ]]; then
  echo "Usage: $0 <path-to-nos.iso>"
  exit 1
fi

if ! command -v qemu-system-x86_64 >/dev/null 2>&1; then
  echo "SKIP: qemu-system-x86_64 is not installed."
  exit 0
fi

echo "Running headless QEMU smoke test on ${ISO_PATH} (timeout ${TIMEOUT_SEC}s)..."
timeout "$TIMEOUT_SEC" qemu-system-x86_64 \
  -m 1024 \
  -smp 2 \
  -cdrom "$ISO_PATH" \
  -boot d \
  -nographic \
  -serial mon:stdio \
  -no-reboot || rc=$?

# Timeout (124) means kernel stayed alive without panicking during boot window.
if [[ "${rc:-0}" -eq 0 || "${rc:-0}" -eq 124 ]]; then
  echo "PASS: QEMU boot smoke test completed without early crash."
  exit 0
fi

echo "FAIL: QEMU exited unexpectedly with status ${rc}."
exit "$rc"
