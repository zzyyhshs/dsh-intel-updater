#!/bin/bash
# Apply a verified DSH Intel app update after the running DSH app exits.
# Environment: APP_PATH DMG_PATH EXPECTED_VERSION EXPECTED_CURRENT_VERSION
#              EXPECTED_SHA256 CACHE_DIR RELAUNCH_AFTER_INSTALL
set -u

APP_PATH="${APP_PATH:?}"
DMG_PATH="${DMG_PATH:?}"
EXPECTED_VERSION="${EXPECTED_VERSION:?}"
EXPECTED_CURRENT_VERSION="${EXPECTED_CURRENT_VERSION:-}"
EXPECTED_SHA256="${EXPECTED_SHA256:?}"
CACHE_DIR="${CACHE_DIR:?}"
RELAUNCH_AFTER_INSTALL="${RELAUNCH_AFTER_INSTALL:-0}"
REQUEST_QUIT_AFTER_STAGE="${REQUEST_QUIT_AFTER_STAGE:-0}"
APP_PATH="${APP_PATH%/}"
APP_EXE="$APP_PATH/Contents/MacOS/DeepSeek Harness"
PARENT_DIR="$(/usr/bin/dirname "$APP_PATH")"
LOG="$CACHE_DIR/update.log"
RESULT_FILE="$CACHE_DIR/last-apply.log"
BACKUP_DIR="$CACHE_DIR/backups"
MOUNT_POINT=""
MOUNTED=0
STAGE_DIR="$PARENT_DIR/.DSH-Update-$EXPECTED_VERSION-p$$.app"
OLD_DIR="$PARENT_DIR/.DSH-Update-old-$EXPECTED_VERSION-p$$.app"
ORIG_MOVED=0
NEW_INSTALLED=0

/bin/mkdir -p "$CACHE_DIR" "$BACKUP_DIR" 2>/dev/null || true

log() {
  printf '%s %s\n' "$(/bin/date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*" >> "$LOG" 2>/dev/null || true
}

write_result() {
  printf '%s %s\n' "$(/bin/date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*" > "$RESULT_FILE" 2>/dev/null || true
}

detach_mount() {
  if [ "$MOUNTED" = "1" ] && [ -n "$MOUNT_POINT" ]; then
    /usr/bin/hdiutil detach "$MOUNT_POINT" >/dev/null 2>&1 || true
    MOUNTED=0
  fi
  if [ -n "$MOUNT_POINT" ]; then
    /bin/rmdir "$MOUNT_POINT" >/dev/null 2>&1 || true
  fi
}

cleanup() {
  detach_mount
  if [ "$NEW_INSTALLED" != "1" ] && [ -e "$STAGE_DIR" ]; then
    /bin/rm -rf "$STAGE_DIR" 2>/dev/null || true
  fi
  if [ "$NEW_INSTALLED" != "1" ] && [ "$ORIG_MOVED" = "1" ] && [ -e "$OLD_DIR" ] && [ ! -e "$APP_PATH" ]; then
    /bin/mv "$OLD_DIR" "$APP_PATH" >/dev/null 2>&1 || true
    ORIG_MOVED=0
  fi
  /bin/rm -f "$CACHE_DIR/app-processes.$$.txt" 2>/dev/null || true
}

trap cleanup EXIT

fail() {
  log "ERROR: $*"
  write_result "failed $EXPECTED_VERSION: $*"
  cleanup
  exit 1
}

skip() {
  log "$*"
  write_result "skipped $EXPECTED_VERSION: $*"
  exit 0
}

read_version() {
  /usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$1/Contents/Info.plist" 2>/dev/null
}

read_bundle_id() {
  /usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$1/Contents/Info.plist" 2>/dev/null
}

check_app() {
  app="$1"
  version="$(read_version "$app")"
  if [ "$version" != "$EXPECTED_VERSION" ]; then
    fail "app bundle version is '${version:-unknown}', expected $EXPECTED_VERSION ($app)"
  fi
  bundle_id="$(read_bundle_id "$app")"
  if [ "$bundle_id" != "com.deepseek.harness" ]; then
    fail "unexpected bundle identifier '${bundle_id:-unknown}' ($app)"
  fi
  exe="$app/Contents/MacOS/DeepSeek Harness"
  if [ ! -x "$exe" ]; then
    fail "app executable is missing ($exe)"
  fi
  arch="$(/usr/bin/file -b "$exe" 2>/dev/null || true)"
  case "$arch" in
    *x86_64*) ;;
    *) fail "app executable is not Intel x86_64 ($arch)" ;;
  esac
  if ! /usr/bin/codesign --verify --deep --strict "$app" >/dev/null 2>&1; then
    # Ad-hoc signed builds pass verification; report details only when it fails.
    log "warning: codesign verification failed for $app"
  fi
}

log "start: target=$EXPECTED_VERSION required_current=$EXPECTED_CURRENT_VERSION app=$APP_PATH dmg=$DMG_PATH"

# Confirm the app on disk is still the build this update was prepared for.
if [ ! -d "$APP_PATH" ]; then
  fail "installed app is missing ($APP_PATH)"
fi
current_version="$(read_version "$APP_PATH")"
if [ -z "$current_version" ]; then
  fail "cannot read installed app version ($APP_PATH)"
fi
if [ "$current_version" = "$EXPECTED_VERSION" ]; then
  skip "app is already at $EXPECTED_VERSION"
fi
if [ "$current_version" != "$EXPECTED_CURRENT_VERSION" ]; then
  fail "installed version changed: '$current_version' (prepared for '$EXPECTED_CURRENT_VERSION')"
fi
if [ ! -f "$DMG_PATH" ]; then
  fail "staged DMG is missing ($DMG_PATH)"
fi

# Verify the cached DMG again immediately before using it.
actual_sha="$(/usr/bin/shasum -a 256 "$DMG_PATH" 2>/dev/null | /usr/bin/awk '{print $1}')"
if [ "$actual_sha" != "$EXPECTED_SHA256" ]; then
  fail "staged DMG checksum mismatch"
fi

# Prepare a complete replacement next to the installed app while DSH still runs.
MOUNT_POINT="$(/usr/bin/mktemp -d "$CACHE_DIR/mount.XXXXXX")" || fail "cannot create DMG mount directory"
if ! /usr/bin/hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$MOUNT_POINT" "$DMG_PATH" >/dev/null 2>&1; then
  fail "cannot mount DMG"
fi
MOUNTED=1
SRC_APP="$MOUNT_POINT/DeepSeek Harness.app"
if [ ! -d "$SRC_APP" ]; then
  fail "DeepSeek Harness.app is missing inside the DMG"
fi
check_app "$SRC_APP"

if [ -e "$STAGE_DIR" ]; then
  /bin/rm -rf "$STAGE_DIR" || fail "cannot clear stale staging directory"
fi
if ! /usr/bin/ditto "$SRC_APP" "$STAGE_DIR"; then
  fail "cannot copy the new app next to the installed app (is $PARENT_DIR writable?)"
fi
check_app "$STAGE_DIR"
detach_mount

# Do not touch the app while it is running. A normal quit settles this wait.
# macOS pgrep does not reliably match the absolute app path, so inspect a ps snapshot instead.
app_running() {
  /bin/ps -axo pid=,command= > "$CACHE_DIR/app-processes.$$.txt" 2>/dev/null || return 0
  /usr/bin/awk -v needle="$APP_EXE" '
    {
      line = $0
      sub(/^[[:space:]]*/, "", line)
      sub(/^[0-9]+[[:space:]]+/, "", line)
      if (index(line, needle) == 1) found = 1
    }
    END { exit(found ? 0 : 1) }
  ' "$CACHE_DIR/app-processes.$$.txt"
}

log "staged at $STAGE_DIR; waiting for the installed DSH app to exit"
if [ "$REQUEST_QUIT_AFTER_STAGE" = "1" ]; then
  log "requesting DSH to quit for the update"
  if ! /usr/bin/osascript -e 'on run argv' -e 'tell application (item 1 of argv) to quit' -e 'end run' "$APP_PATH" >/dev/null 2>&1; then
    log "warning: could not request DSH to quit; waiting for a manual exit"
  fi
fi
waited=0
while app_running; do
  /bin/sleep 2
  waited=$((waited + 2))
  if [ "$waited" -ge 2592000 ]; then
    fail "timed out waiting for DSH to exit"
  fi
done

# The user may have installed something else while we waited; never overwrite it.
current_version="$(read_version "$APP_PATH")"
if [ "$current_version" != "$EXPECTED_CURRENT_VERSION" ]; then
  fail "installed version changed while waiting: '${current_version:-unknown}'"
fi

if ! /bin/mv "$APP_PATH" "$OLD_DIR"; then
  fail "cannot move the current app aside"
fi
ORIG_MOVED=1
if ! /bin/mv "$STAGE_DIR" "$APP_PATH"; then
  /bin/mv "$OLD_DIR" "$APP_PATH" >/dev/null 2>&1 || true
  ORIG_MOVED=0
  fail "cannot put the new app in place"
fi
NEW_INSTALLED=1
ORIG_MOVED=0

# Keep one previous version for a manual rollback.
/bin/rm -rf "$BACKUP_DIR/previous.app" 2>/dev/null || true
if /bin/mv "$OLD_DIR" "$BACKUP_DIR/previous.app" 2>/dev/null; then
  :
elif /usr/bin/ditto "$OLD_DIR" "$BACKUP_DIR/previous.app" 2>/dev/null; then
  /bin/rm -rf "$OLD_DIR" 2>/dev/null || true
else
  log "warning: could not move previous app to $BACKUP_DIR/previous.app; left at $OLD_DIR"
fi

new_version="$(read_version "$APP_PATH")"
if [ "$new_version" != "$EXPECTED_VERSION" ]; then
  fail "installed app now reports '$new_version' instead of '$EXPECTED_VERSION'"
fi
log "installed $EXPECTED_VERSION (previous $EXPECTED_CURRENT_VERSION); backup=$BACKUP_DIR/previous.app"
write_result "success $EXPECTED_VERSION from $EXPECTED_CURRENT_VERSION"

if [ "$RELAUNCH_AFTER_INSTALL" = "1" ]; then
  /usr/bin/open "$APP_PATH" >/dev/null 2>&1 || log "warning: installed update but could not reopen DSH"
fi
exit 0
