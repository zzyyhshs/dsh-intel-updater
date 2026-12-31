// Client half of the DSH Intel Mac updater.
// Adds a Settings section, a manual Check button, and a sidebar Update button
// that appears only after a verified newer DMG has been downloaded.
window.__ModuleLoader__.load({
  id: '@local/dsh-intel-updater',
  factory(require) {
    const React = require('react')
    const { useSyncExternalStore } = React
    const h = React.createElement
    const NS = 'dshIntelUpdater'
    const ROUTE = '/dsh-intel-updater'
    const zh = {
      nav: 'DSH 更新',
      title: 'DSH Intel Mac 更新',
      intro: '这里只管理 DSH 应用本身的更新。插件启用时会自动检查 GitHub Releases，并在发现新版本后下载、校验，再在后台准备好替换应用。默认只考虑正式版，跳过 alpha、beta、rc 等预发布版本；可在下方开启“使用 Alpha 版本”。准备好后左下角才会出现“更新”按钮；点击后 DSH 会立即退出，替换应用并自动重新打开。插件自身的更新设置位于 插件 → DSH Intel Mac 更新 → 设置。',
      running: '正在运行',
      onDisk: '磁盘上的应用',
      latest: '最新版本',
      check: '检查更新',
      checking: '正在检查…',
      update: '更新',
      updating: '正在更新…',
      saving: '正在保存设置…',
      updateTitle: '安装已准备好的新版本（退出 DSH 后完成）',
      updateTitleAuto: '立即安装已准备好的新版本并自动重启 DSH',
      useAlpha: '使用 Alpha 版本',
      useAlphaHint: '关闭时只考虑正式版，跳过 alpha、beta、rc 等预发布版本；开启后也接收预发布版本。',
      loading: '正在读取更新状态…',
      notChecked: '尚未检查更新。',
      upToDate: '已是最新版本（{version}）。',
      downloading: '发现新版本 {version}，正在自动下载并校验…',
      preparing: '新版本 {version} 已下载，正在后台准备替换应用；准备好后左下角会出现“更新”按钮。',
      updateReady: '新版本 {version} 已准备好。点击左下角“更新”按钮安装。',
      updateReadyAuto: '新版本 {version} 已准备好。点击左下角“更新”按钮后，DSH 会立即退出并自动重启完成更新。',
      installing: '已开始安装 {version}，退出并重新打开 DSH 后完成。',
      installingAuto: '已开始安装 {version}，DSH 将自动退出并重启。',
      pendingRestart: '{version} 已安装到磁盘，请退出并重新打开 DSH 完成更新。',
      cancelled: '已取消版本 {version} 的自动下载；点击“检查更新”可以重试。',
      noRelease: '没有找到完整的 Intel Mac 版本。',
      noStableRelease: '没有找到正式版 Release，已跳过预发布版本；开启“使用 Alpha 版本”后将包含这些版本。',
      checkFailed: '检查更新失败。',
      pluginUpdate: '插件更新',
      pluginUpdateIntro: '这里只更新 DSH Intel Mac 更新插件本身，而不是 DSH 应用。更新来自该插件的 GitHub Release；关闭“自动更新插件”时，需要手动点击“更新插件”。',
      pluginCurrentVersion: '当前插件版本',
      pluginLatestVersion: '最新插件版本',
      pluginAutoUpdate: '自动更新插件',
      pluginAutoUpdateHint: '开启后，插件会在发现并下载新版本时自动替换自身并重新加载。不会自动更新 DSH 应用。',
      pluginCheck: '检查插件更新',
      pluginUpdateAction: '更新插件',
      pluginNotChecked: '尚未检查插件更新。',
      pluginUpToDate: '插件已是最新版本。',
      pluginAvailable: '插件新版本 {version} 可用。',
      pluginAutoUpdateOn: '插件自动更新已开启。',
      pluginAutoUpdateOff: '插件自动更新已关闭。',
      unknown: '未知',
    }
    const en = {
      nav: 'DSH updates',
      title: 'DSH Intel Mac updates',
      intro: 'This page manages updates for the DSH app only. While this plugin is enabled, it checks GitHub Releases automatically, downloads and verifies new Intel builds, and prepares the replacement app in the background. By default only stable releases are considered; alpha, beta, and rc prereleases are skipped unless “Use alpha versions” is enabled below. The Update button appears in the sidebar once an update is ready; clicking it makes DSH quit immediately, replace the app, and reopen automatically. The plugin’s own update settings live in Plugins → DSH Intel Mac updater → Settings.',
      running: 'Running',
      onDisk: 'On-disk app',
      latest: 'Latest release',
      check: 'Check for updates',
      checking: 'Checking…',
      update: 'Update',
      updating: 'Updating…',
      saving: 'Saving settings…',
      updateTitle: 'Install the prepared update (finishes after DSH exits)',
      updateTitleAuto: 'Install the prepared update now and restart DSH automatically',
      useAlpha: 'Use alpha versions',
      useAlphaHint: 'When off, only stable releases are considered; alpha, beta, and rc prereleases are skipped. Turn on to include prereleases.',
      loading: 'Reading update status…',
      notChecked: 'Updates have not been checked yet.',
      upToDate: 'Up to date ({version}).',
      downloading: 'New version {version} found; downloading and verifying…',
      preparing: 'Version {version} is downloaded; preparing the replacement in the background. The Update button will appear when it is ready.',
      updateReady: 'Version {version} is ready. Click Update in the sidebar to install it.',
      updateReadyAuto: 'Version {version} is ready. Click Update in the sidebar; DSH will quit and restart immediately.',
      installing: 'Installing {version}; quit and reopen DSH to finish.',
      installingAuto: 'Installing {version}; DSH will quit and restart automatically.',
      pendingRestart: '{version} is installed on disk. Quit and reopen DSH to finish the update.',
      cancelled: 'Automatic download of {version} was cancelled. Check for updates to retry.',
      noRelease: 'No complete Intel Mac release was found.',
      noStableRelease: 'No stable release was found; prereleases were skipped. Turn on “Use alpha versions” to include them.',
      checkFailed: 'Checking for updates failed.',
      pluginUpdate: 'Plugin update',
      pluginUpdateIntro: 'This updates only the DSH Intel Mac updater plugin itself, not the DSH app. Updates come from the plugin’s GitHub Releases. With “Auto-update plugin” off, click Update plugin manually.',
      pluginCurrentVersion: 'Current plugin version',
      pluginLatestVersion: 'Latest plugin version',
      pluginAutoUpdate: 'Auto-update plugin',
      pluginAutoUpdateHint: 'When on, the plugin replaces itself and reloads when a new version is found. It never updates the DSH app.',
      pluginCheck: 'Check plugin updates',
      pluginUpdateAction: 'Update plugin',
      pluginNotChecked: 'Plugin updates have not been checked yet.',
      pluginUpToDate: 'The plugin is up to date.',
      pluginAvailable: 'Plugin version {version} is available.',
      pluginAutoUpdateOn: 'Plugin auto-update is on.',
      pluginAutoUpdateOff: 'Plugin auto-update is off.',
      unknown: 'unknown',
    }

    const CSS = `
      .dsi-page {
        display: flex;
        flex-direction: column;
        gap: 20px;
        width: 100%;
        max-width: 720px;
        min-width: 0;
        color: var(--dsw-alias-label-primary);
      }
      .dsi-title {
        margin: 0;
        font-size: 18px;
        line-height: 28px;
        font-weight: 500;
        color: var(--dsw-alias-label-primary);
      }
      .dsi-intro {
        margin: 0;
        font-size: 14px;
        line-height: 22px;
        color: var(--dsw-alias-label-tertiary);
        overflow-wrap: anywhere;
      }
      .dsi-card {
        display: flex;
        flex-direction: column;
        gap: 14px;
        min-width: 0;
        padding: 16px;
        border: 0.5px solid var(--dsw-alias-border-l1);
        border-radius: var(--dsw-radius-xl);
        background: var(--dsw-alias-bg-layer-1);
      }
      .dsi-rows {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin: 0;
      }
      .dsi-row {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 16px;
        font-size: 13px;
        line-height: 20px;
      }
      .dsi-row dt {
        flex: none;
        color: var(--dsw-alias-label-secondary);
      }
      .dsi-row dd {
        min-width: 0;
        margin: 0;
        text-align: right;
        overflow-wrap: anywhere;
        font-variant-numeric: tabular-nums;
        color: var(--dsw-alias-label-primary);
      }
      .dsi-status {
        margin: 0;
        font-size: 13px;
        line-height: 20px;
        color: var(--dsw-alias-label-secondary);
        overflow-wrap: anywhere;
      }
      .dsi-error {
        margin: 0;
        font-size: 13px;
        line-height: 20px;
        color: var(--dsw-alias-state-error-primary);
        overflow-wrap: anywhere;
      }
      .dsi-setting-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 14px 0 0;
        border-top: 0.5px solid var(--dsw-alias-border-l1);
      }
      .dsi-setting-copy {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
      }
      .dsi-setting-label {
        font-size: 14px;
        line-height: 22px;
        font-weight: 500;
        color: var(--dsw-alias-label-primary);
      }
      .dsi-setting-desc {
        font-size: 13px;
        line-height: 20px;
        color: var(--dsw-alias-label-tertiary);
        overflow-wrap: anywhere;
      }
      .dsi-switch {
        position: relative;
        flex: none;
        box-sizing: border-box;
        width: 36px;
        height: 20px;
        margin: 0;
        padding: 0;
        border: none;
        border-radius: 999px;
        background: var(--dsw-alias-border-l3);
        cursor: pointer;
        transition: background-color 140ms ease;
      }
      .dsi-switch[aria-checked='true'] {
        background: var(--dsw-alias-button-primary-fill);
      }
      .dsi-switch-thumb {
        position: absolute;
        top: 2px;
        left: 2px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: #fff;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
        transition: transform 140ms ease;
      }
      .dsi-switch[aria-checked='true'] .dsi-switch-thumb {
        transform: translateX(16px);
      }
      .dsi-switch:disabled {
        cursor: not-allowed;
        opacity: 0.55;
      }
      .dsi-actions {
        display: flex;
        justify-content: flex-end;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;
      }
      .dsi-button {
        box-sizing: border-box;
        height: 36px;
        padding: 0 14px;
        border: 0.5px solid var(--dsw-alias-border-l3);
        border-radius: var(--dsw-radius-md);
        background: transparent;
        color: var(--dsw-alias-label-primary);
        font-family: inherit;
        font-size: 14px;
        line-height: 22px;
        cursor: pointer;
        white-space: nowrap;
      }
      @media (hover: hover) {
        .dsi-button:hover:not(:disabled) {
          background: var(--dsw-alias-interactive-bg-hover);
        }
      }
      .dsi-button:focus-visible,
      .dsi-foot-button:focus-visible,
      .dsi-switch:focus-visible {
        outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
        outline-offset: 2px;
      }
      .dsi-button:disabled,
      .dsi-foot-button:disabled {
        cursor: not-allowed;
        opacity: 0.55;
      }
      .dsi-foot-button[aria-busy='true'] {
        opacity: 0.85;
      }
      .dsi-foot {
        flex: none;
        display: flex;
        align-items: center;
        width: 100%;
        height: 42px;
        margin: 8px 0 0;
      }
      .dsi-foot-button {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        width: calc(100% + 4px);
        height: 42px;
        margin: 0 -2px;
        padding: 0 10px 0 8px;
        box-sizing: border-box;
        border: none;
        border-radius: var(--dsw-radius-md);
        background: transparent;
        color: var(--dsw-alias-label-primary);
        font-family: inherit;
        font-size: 14px;
        line-height: 22px;
        cursor: pointer;
        overflow: hidden;
      }
      @media (hover: hover) {
        .dsi-foot-button:hover:not(:disabled) {
          background: var(--dsw-alias-interactive-bg-hover);
        }
      }
      .dsi-foot-label {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .dsi-spinner {
        flex: none;
        box-sizing: border-box;
        width: 16px;
        height: 16px;
        border: 1.5px solid currentColor;
        border-right-color: transparent;
        border-radius: 50%;
        opacity: 0.75;
        animation: dsi-spin 0.8s linear infinite;
      }
      .dsi-foot-rail .dsi-spinner {
        width: 18px;
        height: 18px;
      }
      @keyframes dsi-spin {
        to { transform: rotate(360deg); }
      }
      .dsi-foot.dsi-foot-rail {
        width: 36px;
        height: 36px;
        margin: 0;
      }
      .dsi-foot-rail .dsi-foot-button {
        justify-content: center;
        width: 36px;
        height: 36px;
        margin: 0;
        padding: 0;
        gap: 0;
        border-radius: 50%;
      }
    `

    function UpdaterIcon({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
      },
      h('rect', { x: '1.5', y: '1.5', width: '13', height: '13', rx: '3.5', stroke: 'currentColor', strokeWidth: '1.25' }),
      h('path', {
        d: 'M8 4.9v6.1M5.4 8.4 8 11l2.6-2.6', stroke: 'currentColor', strokeWidth: '1.35',
        strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    function createStore() {
      let snapshot = { status: null, loading: true, error: null, action: null }
      const listeners = new Set()
      let active = false
      let timer = null
      let sequence = 0
      const emit = () => { for (const listener of [...listeners]) listener() }
      const set = (patch) => { snapshot = { ...snapshot, ...patch }; emit() }
      const refresh = async () => {
        if (!active) return
        const current = ++sequence
        try {
          const response = await fetch(`${ROUTE}/status`, {
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const status = await response.json()
          if (current !== sequence) return
          set({ status, loading: false, error: null })
        } catch (error) {
          if (current !== sequence) return
          set({ loading: false, error: error instanceof Error ? error.message : String(error) })
        }
      }
      const post = async (path, action, body) => {
        set({ action, error: null })
        try {
          const headers = { accept: 'application/json', 'x-dsh-intel-updater': '1' }
          const init = { method: 'POST', credentials: 'same-origin', headers }
          if (body !== undefined) {
            headers['content-type'] = 'application/json'
            init.body = JSON.stringify(body)
          }
          const response = await fetch(`${ROUTE}${path}`, init)
          const data = await response.json().catch(() => ({}))
          if (!response.ok || data.ok === false) {
            throw new Error(typeof data.error === 'string' ? data.error : `HTTP ${response.status}`)
          }
          if (data.status !== null && typeof data.status === 'object') set({ status: data.status, loading: false })
          else await refresh()
          return data.message
        } catch (error) {
          set({ error: error instanceof Error ? error.message : String(error) })
          throw error
        } finally {
          set({ action: null })
        }
      }
      return {
        getSnapshot: () => snapshot,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        start: () => {
          if (active) return
          active = true
          void refresh()
          timer = window.setInterval(() => {
            if (!document.hidden) void refresh()
          }, 5000)
        },
        stop: () => {
          active = false
          if (timer !== null) {
            window.clearInterval(timer)
            timer = null
          }
        },
        refresh,
        check: () => post('/check', 'checking'),
        update: () => post('/update', 'updating'),
        setUseAlpha: (useAlpha) => post('/use-alpha', 'settings', { useAlpha }),
        pluginCheck: () => post('/plugin-check', 'pluginChecking'),
        pluginUpdate: () => post('/plugin-update', 'pluginUpdating'),
        setPluginAutoUpdate: (pluginAutoUpdate) => post('/plugin-auto-update', 'settings', { pluginAutoUpdate }),
      }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const store = createStore()
        const boundT = ctx.locale.bind(NS)

        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'intel-updater: dictionaries')
        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.dshPlugin = 'dsh-intel-updater'
          style.textContent = CSS
          document.head.appendChild(style)
          return () => style.remove()
        }, 'intel-updater: styles')
        ctx.effect(() => {
          store.start()
          return () => store.stop()
        }, 'intel-updater: status polling')

        function statusText(status, snap, t) {
          if (snap.action === 'checking') return t('checking')
          if (snap.action === 'updating') return t('updating')
          if (snap.action === 'pluginChecking') return t('checking')
          if (snap.action === 'pluginUpdating') return t('updating')
          if (snap.action === 'settings') return t('saving')
          if (status === null) return t('loading')
          if (status.pendingRestartVersion !== null) return t('pendingRestart', { version: status.pendingRestartVersion })
          if (status.helperRunning) return t(status.relaunchAfterInstall ? 'installingAuto' : 'installing', { version: status.stagedVersion ?? status.latestVersion ?? '' })
          if (status.updateReady) return t(status.relaunchAfterInstall ? 'updateReadyAuto' : 'updateReady', { version: status.stagedVersion })
          if (status.preparingUpdate) return t('preparing', { version: status.stagedVersion ?? status.latestVersion ?? '' })
          if (status.lastCheckResult === 'checking') return t('checking')
          if (status.lastCheckResult === 'error') return status.lastCheckError ?? t('checkFailed')
          if (status.latestIsNewer) return t('downloading', { version: status.latestVersion ?? '' })
          if (status.lastCheckResult === 'cancelled') return t('cancelled', { version: status.cancelledVersion ?? '' })
          if (status.lastCheckResult === 'up-to-date') return t('upToDate', { version: status.onDiskVersion ?? '' })
          if (status.lastCheckResult === 'no-release') return t('noRelease')
          if (status.lastCheckResult === 'no-stable-release') return t('noStableRelease')
          return t('notChecked')
        }

        function UpdatesSection(props) {
          const t = props.t ?? boundT
          const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
          const status = snap.status
          const checking = snap.action === 'checking' || status?.lastCheckResult === 'checking'
          const busy = snap.action !== null
          const useAlpha = status?.useAlpha === true
          const toggleDisabled = busy || status === null || status.helperRunning === true
          return h('div', { className: 'dsi-page' },
            h('h2', { className: 'dsi-title' }, t('title')),
            h('p', { className: 'dsi-intro' }, t('intro')),
            h('div', { className: 'dsi-card' },
              h('dl', { className: 'dsi-rows' },
                h('div', { className: 'dsi-row' }, h('dt', null, t('running')), h('dd', null, status?.runningVersion ?? t('unknown'))),
                h('div', { className: 'dsi-row' }, h('dt', null, t('onDisk')), h('dd', null, status?.onDiskVersion ?? t('unknown'))),
                h('div', { className: 'dsi-row' }, h('dt', null, t('latest')), h('dd', null, status?.latestVersion ?? t('unknown')))),
              h('p', { className: 'dsi-status', role: 'status' }, statusText(status, snap, t)),
              snap.error === null ? null : h('p', { className: 'dsi-error', role: 'alert' }, snap.error),
              h('div', { className: 'dsi-setting-row' },
                h('div', { className: 'dsi-setting-copy' },
                  h('span', { className: 'dsi-setting-label' }, t('useAlpha')),
                  h('span', { className: 'dsi-setting-desc' }, t('useAlphaHint'))),
                h('button', {
                  type: 'button',
                  role: 'switch',
                  className: 'dsi-switch',
                  'aria-checked': useAlpha ? 'true' : 'false',
                  'aria-label': t('useAlpha'),
                  title: t('useAlphaHint'),
                  disabled: toggleDisabled,
                  onClick: () => { void store.setUseAlpha(!useAlpha).catch(() => {}) },
                }, h('span', { className: 'dsi-switch-thumb', 'aria-hidden': true }))),
              h('div', { className: 'dsi-actions' },
                h('button', {
                  type: 'button',
                  className: 'dsi-button',
                  disabled: busy || checking,
                  onClick: () => { void store.check().catch(() => {}) },
                }, checking ? t('checking') : t('check')))
            ))
        }

        function PluginSettings(props) {
          const t = props.t ?? boundT
          const subject = props.subject
          if (subject === null || typeof subject !== 'object' || subject.kind !== 'bundle' || subject.pkg?.name !== '@local/dsh-intel-updater') {
            return null
          }
          const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
          const status = snap.status
          const busy = snap.action !== null
          const pluginBusy = busy || status?.pluginUpdating === true
          const pluginAutoUpdate = status?.pluginAutoUpdate === true
          const pluginChecking = snap.action === 'pluginChecking' || status?.pluginLastCheckResult === 'checking'
          let pluginStatus = t('pluginNotChecked')
          if (status?.pluginLastCheckResult === 'error') pluginStatus = status.pluginLastCheckError ?? t('checkFailed')
          else if (status?.pluginUpdateAvailable) pluginStatus = t('pluginAvailable', { version: status.pluginLatestVersion ?? '' })
          else if (status?.pluginLastCheckResult === 'up-to-date') pluginStatus = t('pluginUpToDate')
          else if (status?.pluginLastUpdateResult) pluginStatus = status.pluginLastUpdateResult
          return h('div', { className: 'dsi-page' },
            h('div', { className: 'dsi-card' },
              h('h3', { className: 'dsi-title' }, t('pluginUpdate')),
              h('p', { className: 'dsi-intro' }, t('pluginUpdateIntro')),
              h('dl', { className: 'dsi-rows' },
                h('div', { className: 'dsi-row' }, h('dt', null, t('pluginCurrentVersion')), h('dd', null, status?.pluginVersion ?? t('unknown'))),
                h('div', { className: 'dsi-row' }, h('dt', null, t('pluginLatestVersion')), h('dd', null, status?.pluginLatestVersion ?? t('unknown')))),
              h('p', { className: 'dsi-status', role: 'status' }, pluginStatus),
              h('div', { className: 'dsi-setting-row' },
                h('div', { className: 'dsi-setting-copy' },
                  h('span', { className: 'dsi-setting-label' }, t('pluginAutoUpdate')),
                  h('span', { className: 'dsi-setting-desc' }, t('pluginAutoUpdateHint'))),
                h('button', {
                  type: 'button',
                  role: 'switch',
                  className: 'dsi-switch',
                  'aria-checked': pluginAutoUpdate ? 'true' : 'false',
                  'aria-label': t('pluginAutoUpdate'),
                  title: t('pluginAutoUpdateHint'),
                  disabled: pluginBusy || status === null,
                  onClick: () => { void store.setPluginAutoUpdate(!pluginAutoUpdate).catch(() => {}) },
                }, h('span', { className: 'dsi-switch-thumb', 'aria-hidden': true }))),
              snap.error === null ? null : h('p', { className: 'dsi-error', role: 'alert' }, snap.error),
              h('div', { className: 'dsi-actions' },
                h('button', {
                  type: 'button',
                  className: 'dsi-button',
                  disabled: pluginBusy || pluginChecking || status === null,
                  onClick: () => { void store.pluginCheck().catch(() => {}) },
                }, pluginChecking ? t('checking') : t('pluginCheck')),
                h('button', {
                  type: 'button',
                  className: 'dsi-button',
                  disabled: pluginBusy || status === null || !status.pluginUpdateAvailable,
                  onClick: () => { void store.pluginUpdate().catch(() => {}) },
                }, snap.action === 'pluginUpdating' ? t('updating') : t('pluginUpdateAction'))))
          )
        }

        function UpdateFooterButton(props) {
          const t = props.t ?? boundT
          const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
          const status = snap.status
          if (status === null) return null
          const installing = status.helperRunning === true
          if (status.updateReady !== true && !installing) return null
          const busy = snap.action === 'updating' || installing
          const updateTitle = status.relaunchAfterInstall ? t('updateTitleAuto') : t('updateTitle')
          const title = installing
            ? t(status.relaunchAfterInstall ? 'installingAuto' : 'installing', { version: status.stagedVersion ?? status.latestVersion ?? '' })
            : (snap.error === null ? updateTitle : `${updateTitle}: ${snap.error}`)
          const icon = busy
            ? h('span', { className: 'dsi-spinner', 'aria-hidden': true })
            : h(UpdaterIcon, { size: props.wide ? 16 : 18 })
          return h('div', { className: props.wide ? 'dsi-foot' : 'dsi-foot dsi-foot-rail' },
            h('button', {
              type: 'button',
              className: 'dsi-foot-button',
              title,
              'aria-label': busy ? t('updating') : t('update'),
              'aria-busy': busy ? 'true' : undefined,
              disabled: busy,
              onClick: () => { void store.update().catch(() => {}) },
            },
            icon,
            props.wide ? h('span', { className: 'dsi-foot-label' }, busy ? t('updating') : t('update')) : null))
        }

        function SettingsIcon(props) {
          return h(UpdaterIcon, { size: props.size ?? 16 })
        }

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'intel-updater',
          order: 40,
          label: () => boundT('nav'),
          locale: NS,
        }, UpdatesSection))

        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'intel-updater',
          label: () => boundT('nav'),
        }, SettingsIcon))

        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'intel-updater',
          order: 10,
          label: () => boundT('update'),
          locale: NS,
        }, UpdateFooterButton))

        ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
          name: 'plugins.bundle.settings',
          id: 'intel-updater',
          locale: NS,
        }, PluginSettings))
      },
    }
  },
})
