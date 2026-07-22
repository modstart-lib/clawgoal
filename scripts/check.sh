#!/bin/bash
# Incremental check wrapper for `pnpm run check`
# Only processes files that changed since last successful check.
#
# Usage:
#   pnpm run check                   — incremental (only changed files)
#   FORCE_CHECK=1 pnpm run check     — force full check on everything
#   rm -rf node_modules/.cache/clawgoal-check  — reset cache
#
# Cache: node_modules/.cache/clawgoal-check/stamp

set -euo pipefail

CACHE_DIR="node_modules/.cache/clawgoal-check"
STAMP_FILE="$CACHE_DIR/stamp"
TMP_FILE="_temp/check-changed.tmp"
mkdir -p "$CACHE_DIR" _temp

# ── Helper: check a single backend package's own src/ errors ────────────────
# Usage: check_backend_pkg <package-dir> <package-name>
check_backend_pkg() {
  local pkg_dir="$1"
  local pkg_name="$2"
  local out
  out=$(cd "$pkg_dir" && npx tsc --noEmit 2>&1) || true
  local own_errors
  own_errors=$(echo "$out" | grep -cE "^src/" || true)
  if [ "$own_errors" -gt 0 ]; then
    echo "  ❌ $pkg_name: $own_errors error(s) in src/"
    echo "$out" | grep -E "^src/"
    return 1
  else
    echo "  ✓ $pkg_name: clean"
    return 0
  fi
}

# ── Helper: run tsc check on all backend packages ───────────────────────────
check_all_backend() {
  local failed=0
  for pkg in packages/backend-*; do
    [ -d "$pkg" ] || continue
    [ -f "$pkg/tsconfig.json" ] || continue
    local name
    name=$(basename "$pkg")
    check_backend_pkg "$pkg" "$name" || failed=1
  done
  return "$failed"
}

# ── FORCE_CHECK: skip cache, full run ──────────────────────────────────────

if [ -n "${FORCE_CHECK:-}" ]; then
  echo "🔍 FORCE_CHECK: full check (all files)..."
  vue-tsc --noEmit -p tsconfig.check.json
  eslint "packages/*/src/**/*.{ts,tsx,vue}" --fix
  prettier --write --log-level warn "packages/*/src/**/*.{ts,tsx,vue}"
  echo "🔍 Checking backend packages..."
  check_all_backend
  touch "$STAMP_FILE"
  exit 0
fi

# ── First run: no stamp yet, full check ────────────────────────────────────

if [ ! -f "$STAMP_FILE" ]; then
  echo "🔍 First run: full check (all files)..."
  vue-tsc --noEmit -p tsconfig.check.json
  eslint "packages/*/src/**/*.{ts,tsx,vue}" --fix
  prettier --write --log-level warn "packages/*/src/**/*.{ts,tsx,vue}"
  echo "🔍 Checking backend packages..."
  check_all_backend
  touch "$STAMP_FILE"
  exit 0
fi

# ── Incremental: find files changed since last stamp ───────────────────────

# UI files
find packages/ui* -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.vue' \) \
  -newer "$STAMP_FILE" -print0 2>/dev/null > "$TMP_FILE" || true

# Backend files — also check if any backend package file changed
BACKEND_CHANGED=""
for pkg in packages/backend-*; do
  [ -d "$pkg" ] || continue
  count=$(find "$pkg/src" -type f \( -name '*.ts' -o -name '*.tsx' \) \
    -newer "$STAMP_FILE" -print0 2>/dev/null | tr -cd '\0' | wc -c | tr -d ' ' || true)
  if [ "$count" -gt 0 ] 2>/dev/null; then
    BACKEND_CHANGED="$BACKEND_CHANGED $(basename "$pkg")"
    find "$pkg/src" -type f \( -name '*.ts' -o -name '*.tsx' \) \
      -newer "$STAMP_FILE" -print0 2>/dev/null >> "$TMP_FILE"
  fi
done

if [ ! -s "$TMP_FILE" ]; then
  rm -f "$TMP_FILE"
  echo "✓ No changed files since last check"
  exit 0
fi

FILE_COUNT=$(tr -cd '\0' < "$TMP_FILE" | wc -c | tr -d ' ')
echo "🔍 $FILE_COUNT file(s) changed:"

# vue-tsc (uses tsbuildinfo incremental internally)
echo "  vue-tsc --noEmit ..."
vue-tsc --noEmit -p tsconfig.check.json

# eslint + prettier on changed files only
echo "  eslint --fix ($FILE_COUNT files)..."
xargs -0 eslint --fix < "$TMP_FILE"

echo "  prettier --write ($FILE_COUNT files)..."
xargs -0 prettier --write --log-level warn < "$TMP_FILE"

# Backend tsc check for changed packages
if [ -n "$BACKEND_CHANGED" ]; then
  echo "🔍 Checking changed backend packages:${BACKEND_CHANGED}..."
  for name in $BACKEND_CHANGED; do
    check_backend_pkg "packages/$name" "$name" || true
  done
fi

# Update stamp (after eslint+prettier so their mtime changes are captured)
touch "$STAMP_FILE"
rm -f "$TMP_FILE"
