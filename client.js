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
      title: 'DSH Intel Mac 更新',
      intro: '这里只管理 DSH 应用本身的更新。插件启用时会自动检查 GitHub Releases，并在发现新版本后下载、校验，再在后台准备好替换应用。默认只考虑正式版，跳过 alpha、beta、rc 等预发布版本；可在下方开启“使用 Alpha 版本”。准备好后侧栏会出现更新入口，点击后 DSH 会退出、替换应用并自动重新打开。插件自身的更新设置位于 插件 → DSH Intel Mac 更新 → 设置。',
      running: '正在运行',
      onDisk: '磁盘上的应用',
      latest: '最新版本',
      check: '检查更新',
      checking: '正在检查更新…',
      checkingDetail: '正在检查 GitHub Releases 中的新版本。',
      update: '更新',
      updating: '正在更新…',
      saving: '正在保存设置…',
      updateTitle: '安装已准备好的新版本（退出 DSH 后完成）',
      updateTitleAuto: '立即安装已准备好的新版本并自动重启 DSH',
      installRestart: '安装并重启',
      installUpdate: '安装更新',
      retryUpdate: '重试更新',
      preparingUpdate: '正在准备更新…',
      preparingDetail: '正在后台准备 {version} 的替换应用。',
      installingSidebar: '正在准备重启…',
      useAlpha: '使用 Alpha 版本',
      useAlphaHint: '关闭时只考虑正式版，跳过 alpha、beta、rc 等预发布版本；开启后也接收预发布版本。',
      loading: '正在读取更新状态…',
      notChecked: '尚未检查更新。',
      upToDate: '已是最新版本（{version}）。',
      downloading: '发现新版本 {version}，正在自动下载并校验…',
      preparing: '新版本 {version} 已下载，正在后台准备替换应用；准备好后侧栏会出现更新入口。',
      updateReady: '新版本 {version} 已准备好。点击侧栏的更新按钮安装。',
      updateReadyAuto: '新版本 {version} 已准备好。点击侧栏的更新按钮后，DSH 会立即退出并自动重启完成更新。',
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
      title: 'DSH Intel Mac updates',
      intro: 'This section manages updates for the DSH app only. While this plugin is enabled, it checks GitHub Releases automatically, downloads and verifies new Intel builds, and prepares the replacement app in the background. By default only stable releases are considered; alpha, beta, and rc prereleases are skipped unless “Use alpha versions” is enabled below. Once the update is ready, an update entry appears in the sidebar; clicking it makes DSH quit, replace the app, and reopen automatically. The plugin’s own update settings live in Plugins → DSH Intel Mac updater → Settings.',
      running: 'Running',
      onDisk: 'On-disk app',
      latest: 'Latest release',
      check: 'Check for updates',
      checking: 'Checking for updates…',
      checkingDetail: 'Checking GitHub Releases for a new version.',
      update: 'Update',
      updating: 'Updating…',
      saving: 'Saving settings…',
      updateTitle: 'Install the prepared update (finishes after DSH exits)',
      updateTitleAuto: 'Install the prepared update now and restart DSH automatically',
      installRestart: 'Install and Restart',
      installUpdate: 'Install update',
      retryUpdate: 'Retry update',
      preparingUpdate: 'Preparing update…',
      preparingDetail: 'Preparing the replacement app for {version} in the background.',
      installingSidebar: 'Preparing to restart…',
      useAlpha: 'Use alpha versions',
      useAlphaHint: 'When off, only stable releases are considered; alpha, beta, and rc prereleases are skipped. Turn on to include prereleases.',
      loading: 'Reading update status…',
      notChecked: 'Updates have not been checked yet.',
      upToDate: 'Up to date ({version}).',
      downloading: 'New version {version} found; downloading and verifying…',
      preparing: 'Version {version} is downloaded; preparing the replacement in the background. An update entry will appear in the sidebar when it is ready.',
      updateReady: 'Version {version} is ready. Click the update entry in the sidebar to install it.',
      updateReadyAuto: 'Version {version} is ready. Click the update entry in the sidebar; DSH will quit and restart immediately.',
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
        gap: 24px;
        padding: 14px 0 0;
        border-top: 0.5px solid var(--dsw-alias-border-l2);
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
        font-weight: 400;
        color: var(--dsw-alias-label-primary);
      }
      .dsi-setting-desc {
        font-size: 12px;
        line-height: 18px;
        color: var(--dsw-alias-label-tertiary);
        overflow-wrap: anywhere;
      }
      .dsi-switch {
        box-sizing: border-box;
        position: relative;
        flex: 0 0 auto;
        width: 36px;
        height: 20px;
        padding: 2px;
        border: 0;
        border-radius: 999px;
        corner-shape: round;
        background: var(--dsw-alias-border-l3);
        cursor: pointer;
      }
      .dsi-switch[aria-checked='true'] {
        background: var(--dsw-alias-brand-primary);
      }
      .dsi-switch:disabled {
        cursor: default;
        opacity: 0.5;
      }
      .dsi-switch:focus-visible {
        outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
        outline-offset: 2px;
      }
      .dsi-switch-thumb {
        display: block;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        corner-shape: round;
        background: var(--dsw-alias-switch-thumb);
        transition: transform 120ms ease;
      }
      .dsi-switch[aria-checked='true'] .dsi-switch-thumb {
        background: var(--dsw-alias-label-primary-foreground);
        transform: translateX(16px);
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
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        height: 36px;
        padding: 0 14px;
        border: 0.5px solid transparent;
        border-radius: var(--dsw-radius-md);
        box-shadow: inset 0 0 0 var(--dsh-hairline-width, 0.5px) var(--dsh-button-outline-color, var(--dsw-alias-border-l3));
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
      .dsi-indicator:focus-visible {
        outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
        outline-offset: 2px;
      }
      .dsi-button:disabled {
        cursor: not-allowed;
        opacity: 0.4;
      }
      .dsi-update-item {
        display: flex;
        flex-direction: column;
        gap: 14px;
        min-width: 0;
        padding: 16px 0;
        color: var(--dsw-alias-label-primary);
      }
      .dsi-update-title {
        font-size: 14px;
        line-height: 22px;
        font-weight: 400;
        color: var(--dsw-alias-label-primary);
      }
      .dsi-update-desc {
        margin-top: 4px;
        font-size: 12px;
        line-height: 18px;
        color: var(--dsw-alias-label-tertiary);
        overflow-wrap: anywhere;
      }
      .dsi-rows-compact {
        gap: 4px;
      }
      .dsi-rows-compact .dsi-row {
        font-size: 12px;
        line-height: 18px;
      }
      .dsi-update-item .dsi-status {
        font-size: 12px;
        line-height: 18px;
      }
      .dsi-indicator-wrap {
        display: flex;
        align-items: center;
        width: 100%;
        min-width: 0;
        box-sizing: border-box;
        padding: 4px 12px 2px;
      }
      .dsi-indicator-rail-wrap {
        width: auto;
        justify-content: center;
        padding: 4px 0 8px;
      }
      .dsi-indicator {
        display: inline-grid;
        grid-template-columns: 14px max-content;
        align-items: center;
        column-gap: 4px;
        flex: none;
        height: 28px;
        padding: 0 8px;
        box-sizing: border-box;
        border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary-new-colorprimary-new-color) 20%, transparent);
        border-radius: var(--dsw-radius-sm);
        color: var(--dsw-alias-brand-primary-new-colorprimary-new-color);
        background: color-mix(in srgb, var(--dsw-alias-brand-primary-new-colorprimary-new-color) 8%, transparent);
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        line-height: 18px;
        text-align: left;
        white-space: nowrap;
        cursor: pointer;
      }
      .dsi-indicator[aria-disabled='true'] {
        cursor: default;
      }
      .dsi-indicator-rail {
        display: inline-flex;
        justify-content: center;
        width: 36px;
        height: 36px;
        padding: 0;
        border-radius: 50%;
      }
      .dsi-indicator-icon {
        display: grid;
        place-items: center;
        width: 14px;
        height: 14px;
      }
      .dsi-indicator-error-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        corner-shape: round;
        background: currentColor;
      }
      .dsi-indicator-spin {
        animation: dsi-spin 1s linear infinite;
      }
      @keyframes dsi-spin {
        to { transform: rotate(360deg); }
      }
      @media (prefers-reduced-motion: reduce) {
        .dsi-indicator-spin {
          animation: none;
        }
      }
    `

    function DownloadIcon({ size = 14 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
      },
      h('path', {
        d: 'M8 2.5v7.2M5.2 7.2 8 10l2.8-2.8M3 12.5h10', stroke: 'currentColor', strokeWidth: '1.35',
        strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    function SpinnerIcon({ size = 14 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
        className: 'dsi-indicator-spin',
      },
      h('circle', { cx: '8', cy: '8', r: '5.5', stroke: 'currentColor', strokeOpacity: '0.25', strokeWidth: '1.5' }),
      h('path', { d: 'M8 2.5a5.5 5.5 0 0 1 5.5 5.5', stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round' }))
    }

    function createStore() {
      let snapshot = { status: null, loading: true, error: null, errorAction: null, action: null }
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
          set({ status, loading: false, error: null, errorAction: null })
        } catch (error) {
          if (current !== sequence) return
          set({ loading: false, error: error instanceof Error ? error.message : String(error), errorAction: 'refresh' })
        }
      }
      const post = async (path, action, body) => {
        set({ action, error: null, errorAction: null })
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
          set({ error: error instanceof Error ? error.message : String(error), errorAction: action })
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
        setUseAlpha: (useAlpha) => post('/use-alpha', 'dshSettings', { useAlpha }),
        pluginCheck: () => post('/plugin-check', 'pluginChecking'),
        pluginUpdate: () => post('/plugin-update', 'pluginUpdating'),
        setPluginAutoUpdate: (pluginAutoUpdate) => post('/plugin-auto-update', 'pluginSettings', { pluginAutoUpdate }),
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
          if (snap.action === 'dshSettings') return t('saving')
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
          const showError = snap.error !== null && (snap.errorAction === null || ['checking', 'updating', 'dshSettings', 'refresh'].includes(snap.errorAction))
          return h('div', { className: 'dsi-update-item' },
            h('div', null,
              h('div', { className: 'dsi-update-title' }, t('title')),
              h('div', { className: 'dsi-update-desc' }, t('intro'))),
            h('dl', { className: 'dsi-rows dsi-rows-compact' },
              h('div', { className: 'dsi-row' }, h('dt', null, t('running')), h('dd', null, status?.runningVersion ?? t('unknown'))),
              h('div', { className: 'dsi-row' }, h('dt', null, t('onDisk')), h('dd', null, status?.onDiskVersion ?? t('unknown'))),
              h('div', { className: 'dsi-row' }, h('dt', null, t('latest')), h('dd', null, status?.latestVersion ?? t('unknown')))),
            h('p', { className: 'dsi-status', role: 'status' }, statusText(status, snap, t)),
            showError ? h('p', { className: 'dsi-error', role: 'alert' }, snap.error) : null,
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
                disabled: busy || checking || status === null,
                onClick: () => { void store.check().catch(() => {}) },
              }, checking ? t('checking') : t('check')))
          )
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
          const showError = snap.error !== null && (snap.errorAction === null || ['pluginChecking', 'pluginUpdating', 'pluginSettings', 'refresh'].includes(snap.errorAction))
          let pluginStatus = t('pluginNotChecked')
          if (status?.pluginLastCheckResult === 'error') pluginStatus = status.pluginLastCheckError ?? t('checkFailed')
          else if (status?.pluginUpdateAvailable) pluginStatus = t('pluginAvailable', { version: status.pluginLatestVersion ?? '' })
          else if (status?.pluginLastCheckResult === 'up-to-date') pluginStatus = t('pluginUpToDate')
          else if (snap.action === 'pluginSettings') pluginStatus = t('saving')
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
              showError ? h('p', { className: 'dsi-error', role: 'alert' }, snap.error) : null,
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
          const wide = props.wide !== false
          const installing = status.helperRunning === true
          const checking = snap.action === 'checking' || status.lastCheckResult === 'checking'
          const updating = snap.action === 'updating'
          const preparing = status.preparingUpdate === true
          const ready = status.updateReady === true
          let phase = null
          if (installing || updating) phase = 'installing'
          else if (checking) phase = 'checking'
          else if (preparing) phase = 'preparing'
          else if (ready && !(snap.error !== null && snap.errorAction === 'updating')) phase = 'ready'
          else if (status.lastCheckResult === 'error' || snap.errorAction === 'updating' || snap.errorAction === 'checking') phase = 'error'
          if (phase === null) return null
          const version = status.stagedVersion ?? status.latestVersion ?? ''
          let label
          let detail
          let errorDot = false
          let disabled = false
          if (phase === 'installing') {
            label = t('installingSidebar')
            detail = t(status.relaunchAfterInstall ? 'installingAuto' : 'installing', { version })
            disabled = true
          } else if (phase === 'checking') {
            label = t('checking')
            detail = t('checkingDetail')
            disabled = true
          } else if (phase === 'preparing') {
            label = t('preparingUpdate')
            detail = t('preparingDetail', { version })
            disabled = true
          } else if (phase === 'error') {
            label = t('retryUpdate')
            detail = snap.error ?? status.lastCheckError ?? label
            errorDot = true
          } else {
            label = t(status.relaunchAfterInstall ? 'installRestart' : 'installUpdate')
            detail = snap.error === null
              ? t(status.relaunchAfterInstall ? 'updateTitleAuto' : 'updateTitle')
              : `${t(status.relaunchAfterInstall ? 'updateTitleAuto' : 'updateTitle')}: ${snap.error}`
          }
          const icon = errorDot
            ? h('span', { className: 'dsi-indicator-error-dot', 'aria-hidden': true })
            : disabled
              ? h(SpinnerIcon, { size: 14 })
              : h(DownloadIcon, { size: 14 })
          const retry = () => {
            if (ready) void store.update().catch(() => {})
            else void store.check().catch(() => {})
          }
          const onClick = () => {
            if (disabled) return
            if (phase === 'error') retry()
            else void store.update().catch(() => {})
          }
          return h('div', { className: wide ? 'dsi-indicator-wrap' : 'dsi-indicator-wrap dsi-indicator-rail-wrap' },
            h('button', {
              type: 'button',
              className: wide ? 'dsi-indicator' : 'dsi-indicator dsi-indicator-rail',
              title: detail,
              'aria-label': label,
              'aria-disabled': disabled ? 'true' : undefined,
              onClick,
            },
            h('span', { className: 'dsi-indicator-icon', 'aria-hidden': true }, icon),
            wide ? h('span', null, label) : null))
        }

        ctx.slots.inject('settings.general.group.updates.item', () => ctx.slots.register({
          name: 'settings.general.group.updates.item',
          id: 'intel-updater',
          order: 90,
          label: () => boundT('title'),
          locale: NS,
        }, UpdatesSection))

        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'intel-updater',
          order: 10,
          label: () => boundT('title'),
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
