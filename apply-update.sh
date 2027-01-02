#!/bin/bash
# Prepare a verified DSH Intel app update, or install the prepared app after DSH exits.
#
# prepare mode:
#   HELPER_MODE=prepare APP_PATH DMG_PATH EXPECTED_VERSION EXPECTED_CURRENT_VERSION
#   EXPECTED_SHA256 CACHE_DIR
#   Stages the new app next to the installed app and exits. Nothing is replaced or quit.
#
# apply mode:
#   HELPER_MODE=apply APP_PATH EXPECTED_VERSION EXPECTED_CURRENT_VERSION CACHE_DIR
#   RELAUNCH_AFTER_INSTALL REQUEST_QUIT_AFTER_STAGE
#   Requests DSH to quit immediately, waits for the app to exit, swaps in the prepared app,
#   keeps a backup, and reopens DSH with a clean launch environment.
set -u

HELPER_MODE="${HELPER_MODE:?}"
APP_PATH="${APP_PATH:?}"
EXPECTED_VERSION="${EXPECTED_VERSION:?}"
EXPECTED_CURRENT_VERSION="${EXPECTED_CURRENT_VERSION:-}"
CACHE_DIR="${CACHE_DIR:?}"
RELAUNCH_AFTER_INSTALL="${RELAUNCH_AFTER_INSTALL:-0}"
REQUEST_QUIT_AFTER_STAGE="${REQUEST_QUIT_AFTER_STAGE:-0}"
DMG_PATH="${DMG_PATH:-}"
EXPECTED_SHA256="${EXPECTED_SHA256:-}"
APP_PATH="${APP_PATH%/}"
APP_EXE="$APP_PATH/Contents/MacOS/DeepSeek Harness"
PARENT_DIR="$(/usr/bin/dirname "$APP_PATH")"
LOG="$CACHE_DIR/update.log"
if [ "$HELPER_MODE" = "prepare" ]; then
  RESULT_FILE="$CACHE_DIR/last-prepare.log"
else
  RESULT_FILE="$CACHE_DIR/last-apply.log"
fi
BACKUP_DIR="$CACHE_DIR/backups"
FINAL_STAGE_DIR="$PARENT_DIR/.DSH-Update-$EXPECTED_VERSION.app"
TEMP_STAGE_DIR="$PARENT_DIR/.DSH-Update-$EXPECTED_VERSION-p$$.app"
OLD_DIR="$PARENT_DIR/.DSH-Update-old-$EXPECTED_VERSION-p$$.app"
PROGRESS_FILE="$CACHE_DIR/prepare-progress.json"
MOUNT_POINT=""
MOUNTED=0
PREPARED=0
INSTALLED=0
ORIG_MOVED=0
REQUESTED_QUIT=0
COPY_PID=""

/bin/mkdir -p "$CACHE_DIR" "$BACKUP_DIR" 2>/dev/null || true

log() {
  printf '%s %s\n' "$(/bin/date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*" >> "$LOG" 2>/dev/null || true
}

write_result() {
  printf '%s %s\n' "$(/bin/date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*" > "$RESULT_FILE" 2>/dev/null || true
}

# The Host reads this file while the preparation helper is alive to drive the
# sidebar progress ring. Percent is an integer from 0 to 100.
write_progress() {
  printf '{"percent":%s,"stage":"%s"}\n' "$1" "$2" > "$PROGRESS_FILE.tmp.$$" 2>/dev/null \
    && /bin/mv -f "$PROGRESS_FILE.tmp.$$" "$PROGRESS_FILE" 2>/dev/null || true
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

read_version() {
  /usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$1/Contents/Info.plist" 2>/dev/null
}

read_bundle_id() {
  /usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$1/Contents/Info.plist" 2>/dev/null
}

# pgrep does not reliably match the absolute app path, so inspect a ps snapshot instead.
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

check_app() {
  app="$1"
  verify_signature="${2:-1}"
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
  if [ "$verify_signature" = "1" ] && ! /usr/bin/codesign --verify --deep --strict "$app" >/dev/null 2>&1; then
    # Ad-hoc signed builds pass verification; report details only when it fails.
    log "warning: codesign verification failed for $app"
  fi
}

# open inherits the helper's environment, including ELECTRON_RUN_AS_NODE from the DSH Host.
# Passing that variable makes Electron run as Node and exit immediately, so strip Electron-only
# launch switches before reopening the GUI app.
launch_app() {
  output="$(/usr/bin/env -u ELECTRON_RUN_AS_NODE -u ELECTRON_NO_ATTACH_CONSOLE -u ELECTRON_ENABLE_LOGGING -u ELECTRON_ENABLE_STACK_DUMPING -u NODE_OPTIONS /usr/bin/open -n "$APP_PATH" 2>&1)"
  status=$?
  if [ -n "$output" ]; then
    log "open status=$status output=$output"
  else
    log "open requested (status=$status)"
  fi
  return "$status"
}

wait_for_launch() {
  i=0
  while [ "$i" -lt 15 ]; do
    if app_running; then return 0; fi
    /bin/sleep 1
    i=$((i + 1))
  done
  return 1
}

cleanup() {
  if [ -n "$COPY_PID" ] && kill -0 "$COPY_PID" 2>/dev/null; then
    kill "$COPY_PID" 2>/dev/null || true
  fi
  detach_mount
  /bin/rm -f "$PROGRESS_FILE" "$PROGRESS_FILE.tmp.$$" 2>/dev/null || true
  if [ "$PREPARED" != "1" ] && [ -e "$TEMP_STAGE_DIR" ]; then
    /bin/rm -rf "$TEMP_STAGE_DIR" 2>/dev/null || true
  fi
  if [ "$INSTALLED" != "1" ] && [ "$ORIG_MOVED" = "1" ] && [ -e "$OLD_DIR" ] && [ ! -e "$APP_PATH" ]; then
    /bin/mv "$OLD_DIR" "$APP_PATH" >/dev/null 2>&1 || true
    ORIG_MOVED=0
  fi
  /bin/rm -f "$CACHE_DIR/app-processes.$$.txt" 2>/dev/null || true
}

trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

fail() {
  log "ERROR: $*"
  write_result "failed $EXPECTED_VERSION: $*"
  cleanup
  # Never leave the user without an app after closing DSH for a failed update.
  if [ "$REQUESTED_QUIT" = "1" ] && [ "$INSTALLED" != "1" ] && [ -d "$APP_PATH" ] && ! app_running; then
    log "reopening DSH after failed update"
    launch_app || true
  fi
  exit 1
}

skip() {
  log "$*"
  write_result "skipped $EXPECTED_VERSION: $*"
  exit 0
}

log "start: mode=$HELPER_MODE target=$EXPECTED_VERSION required_current=$EXPECTED_CURRENT_VERSION app=$APP_PATH dmg=${DMG_PATH:-none}"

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

if [ "$HELPER_MODE" = "prepare" ]; then
  if [ -z "$DMG_PATH" ] || [ ! -f "$DMG_PATH" ]; then
    fail "staged DMG is missing (${DMG_PATH:-empty})"
  fi
  if [ -z "$EXPECTED_SHA256" ]; then
    fail "expected DMG checksum is missing"
  fi

  write_progress 1 "verify-dmg"
  # Verify the cached DMG again immediately before using it.
  actual_sha="$(/usr/bin/shasum -a 256 "$DMG_PATH" 2>/dev/null | /usr/bin/awk '{print $1}')"
  if [ "$actual_sha" != "$EXPECTED_SHA256" ]; then
    fail "staged DMG checksum mismatch"
  fi

  write_progress 3 "mount"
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
  write_progress 6 "validate-source"
  check_app "$SRC_APP" 1

  write_progress 16 "copy"
  # The final directory is the readiness signal observed by the plugin.
  /bin/rm -rf "$FINAL_STAGE_DIR" "$TEMP_STAGE_DIR" 2>/dev/null || true
  total_kb="$(/usr/bin/du -sk "$SRC_APP" 2>/dev/null | /usr/bin/awk '{print $1}')"
  case "$total_kb" in ''|*[!0-9]*) total_kb=0 ;; esac
  /usr/bin/ditto "$SRC_APP" "$TEMP_STAGE_DIR" &
  COPY_PID=$!
  last_percent=16
  while kill -0 "$COPY_PID" 2>/dev/null; do
    if [ "$total_kb" -gt 0 ]; then
      copied_kb="$(/usr/bin/du -sk "$TEMP_STAGE_DIR" 2>/dev/null | /usr/bin/awk '{print $1}')"
      case "$copied_kb" in ''|*[!0-9]*) copied_kb=0 ;; esac
      percent=$((16 + (copied_kb * 70) / total_kb))
      if [ "$percent" -gt 86 ]; then percent=86; fi
      if [ "$percent" -gt "$last_percent" ]; then
        last_percent="$percent"
        write_progress "$percent" "copy"
      fi
    fi
    /bin/sleep 0.5
  done
  if ! wait "$COPY_PID"; then
    COPY_PID=""
    fail "cannot copy the new app next to the installed app (is $PARENT_DIR writable?)"
  fi
  COPY_PID=""
  write_progress 86 "validate-copy"
  check_app "$TEMP_STAGE_DIR" 1
  write_progress 95 "publish"
  detach_mount
  /bin/rm -rf "$FINAL_STAGE_DIR" 2>/dev/null || true
  if ! /bin/mv "$TEMP_STAGE_DIR" "$FINAL_STAGE_DIR"; then
    fail "cannot publish the prepared app at $FINAL_STAGE_DIR"
  fi
  PREPARED=1
  write_progress 100 "done"
  log "prepared at $FINAL_STAGE_DIR; waiting for the user to click Update"
  write_result "prepared $EXPECTED_VERSION"
  exit 0
fi

if [ "$HELPER_MODE" != "apply" ]; then
  fail "unknown helper mode '$HELPER_MODE'"
fi

# The prepared app was fully verified when it was staged; keep the click path fast.
if [ ! -d "$FINAL_STAGE_DIR" ]; then
  fail "prepared update is missing ($FINAL_STAGE_DIR)"
fi
check_app "$FINAL_STAGE_DIR" 0
log "prepared update is ready; starting installation"

if [ "$REQUEST_QUIT_AFTER_STAGE" = "1" ]; then
  if app_running; then
    REQUESTED_QUIT=1
    log "requesting DSH to quit for the update"
    if ! /usr/bin/osascript -e 'on run argv' -e 'tell application (item 1 of argv) to quit' -e 'end run' "$APP_PATH" >/dev/null 2>&1; then
      log "warning: could not request DSH to quit; waiting for a manual exit"
    fi
  else
    log "DSH is already closed; installing without a quit request"
  fi
fi

waited=0
while app_running; do
  /bin/sleep 1
  waited=$((waited + 1))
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
if ! /bin/mv "$FINAL_STAGE_DIR" "$APP_PATH"; then
  /bin/mv "$OLD_DIR" "$APP_PATH" >/dev/null 2>&1 || true
  ORIG_MOVED=0
  fail "cannot put the prepared app in place"
fi
INSTALLED=1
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
  if launch_app && wait_for_launch; then
    log "relaunched DSH at $APP_PATH"
  else
    log "warning: installed update but DSH did not start; retrying launch"
    if launch_app && wait_for_launch; then
      log "relaunched DSH at $APP_PATH on retry"
    else
      log "warning: installed update but could not reopen DSH"
    fi
  fi
fi
exit 0
