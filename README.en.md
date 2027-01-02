# DSH Intel Mac Updater

[中文](README.md) | English

An update plugin for DSH Desktop on Intel Macs (x86_64). It follows DSH's native **Update channel** setting, checks for new versions, downloads them, and prepares a replacement app in the background. **The installed app is replaced only after you click “Install and Restart.”**

![Update plugin entry in the sidebar account row](docs/images/sidebar-account-row.png)

## What it does

- While enabled, it checks GitHub Releases in `zzyyhshs/deepseek-harness` (configurable).
- It uses DSH's native **Update channel** setting: **Stable** accepts only stable releases; **Development** and unlocked **Nightly** also include prereleases.
- It downloads and verifies the Intel x64 package and prepares a replacement copy in the background. **It does not modify the installed app.**
- Once preparation finishes, **Check for updates** becomes **Install and Restart**. Clicking it quits DSH, swaps in the prepared app, keeps a backup of the old version, and reopens DSH.
- The plugin can also update itself from **Plugins → DSH Intel Mac updater → Settings**. Plugin self-updates never update or quit the DSH app.

## UI

### Settings → General → Version and updates

![Update button and result hints in Settings](docs/images/settings-updates.png)

The plugin places its button on the same row as **Current version**:

- Normal state: **Check for updates**.
- While checking, preparing, or installing: the button is disabled and shows the current state. During preparation the ring fills to show progress, while the label still says only “Preparing update…”.
- When a prepared version is available: **Install and Restart** (or **Install update** when automatic restart is disabled).
- On error: **Retry update**; error details appear in the button tooltip.

Below the divider, the left side shows the latest check result (for example, “Up to date (…)” or “Version … is ready; install and restart.”), and the right side shows the attribution **Updates by DSH Intel Mac updater plugin**.

Changing the native **Update channel** makes the plugin re-check automatically. Any downloaded or prepared version that no longer matches the new channel is discarded and evaluated again.

### Sidebar account row

![Hover overlay on the update button](docs/images/sidebar-tooltip.png)

The plugin hides DSH's built-in update indicator and shows its own update button on the right side of the sidebar account row:

- While preparing, it shows a progress-filled ring and “Preparing update…”.
- When ready, it shows “Install and Restart”; on failure, it shows “Retry update” with an error dot.
- Hovering or focusing the button shows an overlay with the action description and **Updates by DSH Intel Mac updater plugin**.
- When idle, up to date, or there is no matching update, no entry is shown in the sidebar; the Settings button and hints remain available.

### Plugin self-update

**Plugins → DSH Intel Mac updater → Settings** contains **Check plugin updates**, **Update plugin**, and **Auto-update plugin** (off by default):

- Plugin updates come from `zzyyhshs/dsh-intel-updater` (configurable) GitHub Releases. Only the plugin itself is replaced and reloaded; the DSH app is never updated.
- With **Auto-update plugin** enabled, a background check automatically downloads, replaces, and reloads the plugin when a new version is found.
- When disabled, clicking **Update plugin** is required to replace and reload it.

## Update flow

1. After the plugin is enabled, it waits `startupDelaySeconds` (default 20 seconds) for the first check, then checks every `checkIntervalMinutes` (default 60 minutes).
2. Versions are filtered by the native **Update channel**: Stable accepts only stable releases; Development and unlocked Nightly accept alpha/beta/rc prereleases.
3. Only complete Releases containing the Intel x64 DMG, checksum file, and `source.json` are selected. Version, bundle ID, and x86_64 architecture are verified.
4. After download, the SHA-256 is verified. The plugin then copies the new app to `.DSH-Update-<version>.app` next to the installed app and verifies it again. Progress is updated during the copy and drives the sidebar progress ring.
5. Clicking **Install and Restart** asks DSH to quit. Once DSH has fully exited, the helper swaps in the new app, saves the old version to `backups/previous.app`, and reopens the new version.
6. If the app on disk has been updated while the old process is still running, the UI shows a restart-pending state. Quit DSH completely and reopen it to finish.

Release packages are built and uploaded by the repository owner. They are **not Developer ID signed or notarized**. Use only repositories you trust. See “Safety and rollback” below.

## Safety and rollback

- The installed app is untouched until you click **Install and Restart**.
- Before replacing it, the old app is saved to `$DSH_HOME/plugin-data/dsh-intel-updater/backups/previous.app`. Each successful installation overwrites this backup.
- There is no automatic rollback. If a new version fails to start, quit DSH and move `backups/previous.app` back to `/Applications/DeepSeek Harness.app`. (The plugin project uses `DSH_HOME` for its data directory.)
- Plugin self-updates accept only stable plugin releases and check that the new plugin is compatible with the running DSH version. Incompatible updates are refused and the old version is kept. If reloading fails, the plugin attempts to restore the old files from backup.
- The current user must have write permission for `DeepSeek Harness.app` and its parent directory. Otherwise preparation or replacement fails and logs the error; the installed app is left unchanged.
- When reopening DSH, the helper clears launch variables inherited from the current Host such as `ELECTRON_RUN_AS_NODE`, so the new app does not start in Node mode and exit immediately.
- If GitHub API requests are rate-limited, the plugin records a retry time and uses its local cache during the cooldown; automatic checks skip the cooldown, while manual **Check for updates** still tries immediately. Configuring a `GITHUB_TOKEN`/`GH_TOKEN` environment variable or making `gh auth token` available raises the limit.

## Disable and cancel

- Disabling or removing the plugin on the Plugins page stops automatic checks, downloads, and background preparation, removes its settings and sidebar entry, and cleans up downloaded DMGs, prepared app copies, and running helpers.
- If DSH exits normally while a prepared update has not been installed, the prepared copy is kept and can be installed the next time DSH starts.
- Switching the native channel back to **Stable** immediately discards any downloaded or prepared prerelease update. It never downgrades an installed version.
- An installation helper that has already started finishes the replacement and reopens DSH when DSH exits.
- An agent can call `intel_updater_cancel` to cancel a downloaded, preparing, or prepared update. It does not restore or modify the current app.

## Agent tools

These tools are called by the model during a conversation. They are **not** the **Check for updates** or **Install and Restart** buttons in the UI.

| Tool | Purpose |
| --- | --- |
| `intel_updater_status` | Shows the running version, on-disk version, restart-pending state, update channel, latest release, download/preparation state, helper processes, backup path, and last install result. |
| `intel_updater_check` | Checks immediately using the native channel, then downloads, verifies, and prepares in the background. Does not install or quit DSH. |
| `intel_updater_cancel` | Stops preparation/installation helpers, deletes the downloaded DMG and prepared copy, and skips automatic retries for that version. |
| `intel_updater_plugin_check` | Checks whether a newer plugin version is available. |
| `intel_updater_plugin_update` | Downloads and installs the latest stable plugin, backs up the old files, and reloads the plugin. Does not update or quit the DSH app. |

## Configuration

The configuration file is `$DSH_HOME/profiles/desktop/cordis.patch.yml` (usually `~/.dsh/profiles/desktop/cordis.patch.yml`). Add an override entry like this to the top-level array. An id override replaces the whole config block, so keep every field you need:

```yaml
- id: dsh-intel-updater
  name: "@local/dsh-intel-updater"
  config:
    repository: zzyyhshs/deepseek-harness
    pluginRepository: zzyyhshs/dsh-intel-updater
    checkOnStartup: true
    startupDelaySeconds: 20
    checkIntervalMinutes: 60
    relaunchAfterInstall: true
    pluginAutoUpdate: false
    appPath: ''
```

After editing the file manually, disable and re-enable the plugin on the Plugins page, or restart DSH. The native **Update channel** can be changed directly in the UI; the plugin notices immediately without a restart.

| Option | Default | Description |
| --- | --- | --- |
| `repository` | `zzyyhshs/deepseek-harness` | GitHub repository (`owner/repo`) providing the DSH app |
| `pluginRepository` | `zzyyhshs/dsh-intel-updater` | GitHub repository (`owner/repo`) providing this plugin |
| `checkOnStartup` | `true` | Whether to run a delayed first check after the plugin is enabled |
| `startupDelaySeconds` | `20` | Delay before the first check, in seconds |
| `checkIntervalMinutes` | `60` | Automatic check interval, in minutes |
| `relaunchAfterInstall` | `true` | Whether clicking update immediately quits, replaces, and reopens DSH; when `false`, only the helper starts, waiting for a manual quit and not reopening automatically |
| `pluginAutoUpdate` | `false` | Whether to update the plugin itself automatically; when off, click **Update plugin** |
| `appPath` | `''` | Empty uses the running `DeepSeek Harness.app` automatically |

## State and logs

Location: `$DSH_HOME/plugin-data/dsh-intel-updater` (usually `~/.dsh/plugin-data/dsh-intel-updater`).

| File/directory | Purpose |
| --- | --- |
| `state.json` | Last check, restart-pending state, downloaded/install state, helper PIDs |
| `prepare-progress.json` | Preparation stage and progress percentage; exists only while the preparation helper is running |
| `update.log` | Check, preparation, and installation logs |
| `last-prepare.log` | Last preparation helper result |
| `last-apply.log` | Last installation helper result |
| `backups/previous.app` | Backup of the previous app version |
| `releases-cache.json`, `plugin-releases-cache.json` | Release-list caches |
| `plugin-downloads/`, `plugin-backups/` | Plugin self-update downloads and backups |

## Developer notes

The following is for repository maintainers and automation; regular users can skip it.

### Automated compatibility workflow

`.github/workflows/dsh-compat.yml` runs hourly and checks the latest Intel Mac DSH release:

- Checks the declared DSH version range.
- Runs a real DSH runtime smoke test with `dsh --profile compat --dump-config-schema` to confirm the plugin loads and its `Config` is valid.
- Widens `engines.dsh` automatically when needed; if an OpenAI-compatible model endpoint is configured, it can generate fixes and re-validate (up to 2 attempts, rolling back on failure).
- On success, bumps the plugin version, updates `USER_AGENT`, pushes `main`, and creates a `v<version>` tag and GitHub Release.

Optional manual inputs: `dry_run` checks without changing the repo; `simulate_break` injects an error into a temporary copy to exercise the AI repair flow; `probe_ai` verifies the model endpoint configuration.

AI repair needs `AI_API_KEY` (or `OPENAI_API_KEY`) in repository Secrets and `AI_API_URL` in Variables, optionally `AI_MODEL`. Without AI credentials, only deterministic range widening and validation run. The release repository can also send a `repository_dispatch` event of type `dsh-release` to trigger this workflow immediately.

### Verified version record

The root `dsh-compatibility.json` records DSH versions verified by the plugin using `schemaVersion`, `pluginVersion`, `enginesDsh`, and `verifiedDshVersions`. After a successful real-runtime check, the workflow updates it via `scripts/compat-agent.mjs --dsh-version <version> --record-only`.

### Related scripts

- `scripts/latest-dsh.mjs`: reads the latest Intel Mac release version from the DSH repository.
- `scripts/compat-check.mjs`: SemVer range checks and the real DSH smoke test.
- `scripts/compat-agent.mjs`: compatibility decisions, range widening, repair validation, rollback, and release notes.

### Version requirements

- Supports only DSH Desktop on macOS x64 (Intel).
- Current plugin version: `0.4.0`; `engines.dsh`: `^0.4.0-rc.2`.
