// Client half of the DSH Intel Mac updater.
// Adds a Settings section, a manual Check button, and a sidebar Update button
// that appears only after a verified newer DMG has been downloaded.
window.__ModuleLoader__.load({
  id: '@local/dsh-intel-updater',
  factory(require) {
    const React = require('react')
    const { useEffect, useId, useState, useSyncExternalStore } = React
    const { createPortal } = require('react-dom')
    const h = React.createElement
    const NS = 'dshIntelUpdater'
    const ROUTE = '/dsh-intel-updater'
    const zh = {
      title: 'DSH Intel Mac 更新',
      check: '检查更新',
      checking: '正在检查更新…',
      checkingDetail: '正在检查 GitHub Releases 中的新版本。',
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
      installing: '已开始安装 {version}，退出并重新打开 DSH 后完成。',
      installingAuto: '已开始安装 {version}，DSH 将自动退出并重启。',
      checkFailed: '检查更新失败。',
      resultLoading: '正在读取更新状态…',
      resultNotChecked: '尚未检查更新。',
      resultDownloading: '发现新版本 {version}，正在下载并校验…',
      resultPreparing: '新版本 {version} 已下载，正在后台准备替换应用。',
      resultReady: '新版本 {version} 已准备好，可安装并重启。',
      resultInstalling: '正在安装 {version}，DSH 即将退出并重启。',
      resultPendingRestart: '已安装 {version}，请重启 DSH 完成更新。',
      resultUpToDate: '已是最新版本（{version}）。',
      resultLatest: '已是最新版本。',
      resultNoRelease: '已检查，没有可用的完整 Intel Mac 版本。',
      resultCancelled: '已取消版本 {version} 的自动下载。',
      resultFailed: '检查更新失败：{error}',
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
      providedBy: '更新由 DSH Intel Mac 更新插件提供',
      unknown: '未知',
    }
    const en = {
      title: 'DSH Intel Mac updates',
      check: 'Check for updates',
      checking: 'Checking for updates…',
      checkingDetail: 'Checking GitHub Releases for a new version.',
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
      installing: 'Installing {version}; quit and reopen DSH to finish.',
      installingAuto: 'Installing {version}; DSH will quit and restart automatically.',
      checkFailed: 'Checking for updates failed.',
      resultLoading: 'Reading update status…',
      resultNotChecked: 'Not checked yet.',
      resultDownloading: 'New version {version} found; downloading and verifying…',
      resultPreparing: 'Version {version} is downloaded; preparing the replacement in the background.',
      resultReady: 'Version {version} is ready; install and restart.',
      resultInstalling: 'Installing {version}; DSH will quit and restart.',
      resultPendingRestart: '{version} is installed; restart DSH to finish.',
      resultUpToDate: 'Up to date ({version}).',
      resultLatest: 'Up to date.',
      resultNoRelease: 'Checked; no complete Intel Mac release is available.',
      resultCancelled: 'Automatic download of {version} was cancelled.',
      resultFailed: 'Checking for updates failed: {error}',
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
      providedBy: 'Updates by DSH Intel Mac updater plugin',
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
      .dsi-update-actions {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        min-width: 0;
        pointer-events: none;
      }
      .dsi-update-action-row {
        display: flex;
        justify-content: flex-end;
        align-items: center;
        width: 100%;
        height: 54px;
        margin-top: -54px;
        padding: 0 0 0 190px;
        box-sizing: border-box;
        pointer-events: none;
      }
      .dsi-update-action-row .dsi-button {
        flex: none;
        pointer-events: auto;
      }
      .dsi-button-primary {
        border-color: transparent;
        background: var(--dsw-alias-button-primary-fill);
        color: var(--dsw-alias-label-primary-foreground);
      }
      @media (hover: hover) {
        .dsi-button-primary:hover:not(:disabled) {
          background: var(--dsw-alias-button-primary-hover);
        }
      }
      .dsi-update-meta {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px 16px;
        width: 100%;
        padding: 16px 0;
        box-sizing: border-box;
        pointer-events: none;
      }
      .dsi-check-result {
        flex: 1 1 200px;
        min-width: 0;
        color: var(--dsw-alias-label-secondary);
        font-size: 12px;
        line-height: 16px;
        text-align: left;
        overflow-wrap: anywhere;
      }
      .dsi-check-result-error {
        color: var(--dsw-alias-state-error-primary);
      }
      .dsi-provider-note {
        flex: 0 1 auto;
        min-width: 0;
        max-width: 100%;
        color: var(--dsw-alias-brand-primary);
        font-size: 12px;
        font-weight: 500;
        line-height: 16px;
        text-align: right;
        overflow-wrap: anywhere;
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
      .dsi-indicator-anchor {
        position: relative;
        display: flex;
        align-items: center;
        flex: none;
        min-width: 0;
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
      .dsi-indicator-progress-circle {
        transition: stroke-dashoffset 0.4s linear;
      }
      .dsi-tooltip {
        position: absolute;
        right: 0;
        bottom: calc(100% + 8px);
        z-index: 60;
        display: flex;
        flex-direction: column;
        gap: 2px;
        box-sizing: border-box;
        width: max-content;
        max-width: min(280px, calc(100vw - 24px));
        padding: 3px 7px;
        border-radius: var(--dsw-radius-sm);
        background: var(--dsw-alias-tooltip-bg);
        color: var(--dsw-alias-tooltip-label);
        font-family: inherit;
        font-size: 13px;
        line-height: 20px;
        white-space: pre-line;
        overflow-wrap: break-word;
        pointer-events: none;
        opacity: 0;
        visibility: hidden;
        transition: opacity 0.15s var(--ds-ease-in-out);
      }
      .dsi-indicator-anchor:hover .dsi-tooltip,
      .dsi-indicator-anchor:focus-within .dsi-tooltip,
      .dsi-indicator-anchor[data-tooltip-open='true'] .dsi-tooltip {
        opacity: 1;
        visibility: visible;
      }
      .dsi-tooltip-provider {
        opacity: 0.8;
      }
      .dsi-indicator-rail-wrap .dsi-indicator-anchor {
        width: 36px;
      }
      .dsi-indicator-rail-wrap .dsi-tooltip {
        right: auto;
        left: 0;
      }
      @keyframes dsi-spin {
        to { transform: rotate(360deg); }
      }
      @media (prefers-reduced-motion: reduce) {
        .dsi-indicator-spin {
          animation: none;
        }
        .dsi-indicator-progress-circle {
          transition: none;
        }
        .dsi-tooltip {
          transition: none;
        }
      }
      /* The plugin replaces DSH's built-in update indicator in the account row. */
      div:has(> [data-slot='settings.launcher']) > button[aria-disabled]:not([data-phase]) {
        display: none !important;
      }
      [data-slot='sidebar.toggle.badge'] {
        display: none !important;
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

    function ProgressRingIcon({ size = 14, percent = 0 }) {
      const clamped = Math.max(0, Math.min(100, Number(percent) || 0))
      const radius = 5.5
      const circumference = 2 * Math.PI * radius
      const offset = circumference * (1 - clamped / 100)
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
        style: { transform: 'rotate(-90deg)' },
      },
      h('circle', { cx: 8, cy: 8, r: radius, stroke: 'currentColor', strokeOpacity: '0.25', strokeWidth: '1.5' }),
      h('circle', {
        cx: 8, cy: 8, r: radius, stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round',
        strokeDasharray: `${circumference}`,
        strokeDashoffset: `${offset}`,
        className: 'dsi-indicator-progress-circle',
      }))
    }

    function findAccountRow() {
      if (typeof document === 'undefined') return null
      const launcher = document.querySelector('[data-slot="settings.launcher"]')
      return launcher !== null && launcher !== undefined ? launcher.parentElement ?? null : null
    }

    function useAccountRowTarget(enabled) {
      const [target, setTarget] = useState(() => (enabled ? findAccountRow() : null))
      useEffect(() => {
        if (!enabled) {
          setTarget(null)
          return undefined
        }
        let active = true
        let observer = null
        let timer = null
        const update = () => {
          if (!active) return
          const next = findAccountRow()
          setTarget((current) => (current === next ? current : next))
          if (next !== null && observer !== null) {
            observer.disconnect()
            observer = null
          }
          if (next === null && observer === null && typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.body !== null) {
            observer = new MutationObserver(update)
            observer.observe(document.body, { childList: true, subtree: true })
          }
        }
        update()
        timer = window.setInterval(update, 1000)
        return () => {
          active = false
          if (observer !== null) observer.disconnect()
          if (timer !== null) window.clearInterval(timer)
        }
      }, [enabled])
      return target
    }

    function createStore() {
      let snapshot = { status: null, loading: true, error: null, errorAction: null, action: null }
      const listeners = new Set()
      let active = false
      let timer = null
      let progressTimer = null
      let sequence = 0
      let channelSubscription = null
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
      const notifyChannelChanged = async () => {
        try {
          const headers = { accept: 'application/json', 'x-dsh-intel-updater': '1' }
          const response = await fetch(`${ROUTE}/channel-changed`, { method: 'POST', credentials: 'same-origin', headers })
          const data = await response.json().catch(() => ({}))
          if (response.ok && data.status !== null && typeof data.status === 'object') {
            set({ status: data.status, loading: false, error: null, errorAction: null })
          } else {
            await refresh()
          }
        } catch {
          // Native channel changes are best-effort; polling still picks up the new channel.
        }
      }
      let channelBridge = null
      let lastChannel = null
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
          progressTimer = window.setInterval(() => {
            const current = snapshot.status
            if (!document.hidden && current !== null
              && (current.preparingUpdate === true || current.prepareRunning === true || current.helperRunning === true)) {
              void refresh()
            }
          }, 1000)
          const bridge = window.dshDesktop?.protocolVersion === 1 ? window.dshDesktop.updates?.channels : undefined
          if (bridge !== undefined && typeof bridge.get === 'function') {
            channelBridge = bridge
            const received = (state) => {
              const channel = state?.channel
              if (typeof channel !== 'string' || channel === lastChannel) return
              const initial = lastChannel === null
              lastChannel = channel
              if (!initial) void notifyChannelChanged()
            }
            void bridge.get().then(received, () => {})
            if (typeof bridge.subscribe === 'function') {
              try { channelSubscription = bridge.subscribe(received) } catch { /* ignore */ }
            }
          }
        },
        stop: () => {
          active = false
          if (timer !== null) {
            window.clearInterval(timer)
            timer = null
          }
          if (progressTimer !== null) {
            window.clearInterval(progressTimer)
            progressTimer = null
          }
          if (channelBridge !== null && channelSubscription !== null) {
            try { channelSubscription() } catch { /* ignore */ }
          }
          channelBridge = null
          channelSubscription = null
          lastChannel = null
        },
        refresh,
        check: () => post('/check', 'checking'),
        update: () => post('/update', 'updating'),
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

        function checkResultText(status, snap, error, t) {
          if (status === null) return { text: t('resultLoading'), error: false }
          if (snap.action === 'checking' || status.lastCheckResult === 'checking') return { text: t('checking'), error: false }
          if (snap.action === 'updating' || status.helperRunning) {
            return { text: t('resultInstalling', { version: status.stagedVersion ?? status.latestVersion ?? '' }), error: false }
          }
          if (status.pendingRestartVersion !== null) return { text: t('resultPendingRestart', { version: status.pendingRestartVersion }), error: false }
          if (status.updateReady) return { text: t('resultReady', { version: status.stagedVersion ?? '' }), error: false }
          if (status.preparingUpdate) return { text: t('resultPreparing', { version: status.stagedVersion ?? status.latestVersion ?? '' }), error: false }
          if (status.lastCheckResult === 'error') return { text: error === null ? t('checkFailed') : t('resultFailed', { error }), error: true }
          if (status.latestIsNewer || status.lastCheckResult === 'update-available') {
            return { text: t('resultDownloading', { version: status.latestVersion ?? '' }), error: false }
          }
          if (status.lastCheckResult === 'staged') {
            return status.stagedVersion !== null
              ? { text: t('resultPreparing', { version: status.stagedVersion }), error: false }
              : { text: t('resultReady', { version: status.latestVersion ?? '' }), error: false }
          }
          if (status.lastCheckResult === 'up-to-date') {
            return { text: t('resultUpToDate', { version: status.onDiskVersion ?? status.installedVersion ?? '' }), error: false }
          }
          if (status.lastCheckResult === 'no-stable-release') return { text: t('resultLatest'), error: false }
          if (status.lastCheckResult === 'no-release') return { text: t('resultNoRelease'), error: false }
          if (status.lastCheckResult === 'cancelled') return { text: t('resultCancelled', { version: status.cancelledVersion ?? '' }), error: false }
          return { text: t('resultNotChecked'), error: false }
        }

        function UpdateActionItem(props) {
          const t = props.t ?? boundT
          const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
          const status = snap.status
          const checking = snap.action === 'checking' || status?.lastCheckResult === 'checking'
          const updating = snap.action === 'updating' || status?.helperRunning === true
          const preparing = status?.preparingUpdate === true
          const ready = status?.updateReady === true
          const busy = snap.action !== null
          const actionError = snap.error !== null && (snap.errorAction === null || ['checking', 'updating', 'refresh'].includes(snap.errorAction))
            ? snap.error
            : null
          const error = actionError ?? (status?.lastCheckResult === 'error' ? (status.lastCheckError ?? t('checkFailed')) : null)
          const version = status?.stagedVersion ?? status?.latestVersion ?? ''
          const preparePercent = typeof status?.prepareProgress === 'number' ? status.prepareProgress : null
          let label = t('check')
          let disabled = status === null || busy
          let title = t('check')
          let action = 'check'
          if (updating) {
            label = t('installingSidebar')
            disabled = true
            title = t(status.relaunchAfterInstall ? 'installingAuto' : 'installing', { version })
          } else if (checking) {
            label = t('checking')
            disabled = true
            title = t('checkingDetail')
          } else if (preparing) {
            label = preparePercent === null ? t('preparingUpdate') : `${t('preparingUpdate')} ${preparePercent}%`
            disabled = true
            title = t('preparingDetail', { version })
          } else if (ready) {
            label = t(status.relaunchAfterInstall ? 'installRestart' : 'installUpdate')
            action = 'update'
            title = t(status.relaunchAfterInstall ? 'updateTitleAuto' : 'updateTitle')
          } else if (error !== null) {
            label = t('retryUpdate')
            action = 'check'
            title = t('check')
          }
          if (error !== null && !updating && !checking && !preparing) title = `${title}: ${error}`
          const onClick = () => {
            if (disabled) return
            if (action === 'update') void store.update().catch(() => {})
            else void store.check().catch(() => {})
          }
          const spinner = updating || checking || preparing
          const result = checkResultText(status, snap, error, t)
          return h('div', { className: 'dsi-update-actions' },
            h('div', { className: 'dsi-update-action-row' },
              h('button', {
                type: 'button',
                className: action === 'update' ? 'dsi-button dsi-button-primary' : 'dsi-button',
                disabled,
                title,
                onClick,
              }, preparing && preparePercent !== null
                ? h(ProgressRingIcon, { size: 14, percent: preparePercent })
                : spinner ? h(SpinnerIcon, { size: 14 }) : null, label)),
            h('div', { className: 'dsi-update-meta' },
              h('div', {
                className: result.error ? 'dsi-check-result dsi-check-result-error' : 'dsi-check-result',
                role: 'status',
                'aria-live': 'polite',
              }, result.text),
              h('div', { className: 'dsi-provider-note', role: 'note', title: t('providedBy') }, t('providedBy'))))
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
          const wide = props.wide !== false
          const tooltipId = useId()
          const [tooltipOpen, setTooltipOpen] = useState(false)
          const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
          const rowTarget = useAccountRowTarget(wide)
          const status = snap.status
          if (status === null) return null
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
          const preparePercent = typeof status.prepareProgress === 'number' ? status.prepareProgress : null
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
            label = preparePercent === null ? t('preparingUpdate') : `${t('preparingUpdate')} ${preparePercent}%`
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
            : phase === 'preparing' && preparePercent !== null
              ? h(ProgressRingIcon, { size: 14, percent: preparePercent })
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
          const anchor = h('div', {
            className: 'dsi-indicator-anchor',
            'data-tooltip-open': tooltipOpen ? 'true' : 'false',
            onMouseEnter: () => { setTooltipOpen(true) },
            onMouseLeave: () => { setTooltipOpen(false) },
            onFocus: () => { setTooltipOpen(true) },
            onBlur: () => { setTooltipOpen(false) },
          },
            h('button', {
              type: 'button',
              className: wide ? 'dsi-indicator' : 'dsi-indicator dsi-indicator-rail',
              'aria-label': label,
              'aria-describedby': tooltipId,
              'aria-disabled': disabled ? 'true' : 'false',
              onClick,
            },
            h('span', { className: 'dsi-indicator-icon', 'aria-hidden': true }, icon),
            wide ? h('span', null, label) : null),
            h('span', { className: 'dsi-tooltip', role: 'tooltip', id: tooltipId },
              h('span', null, detail),
              h('span', { className: 'dsi-tooltip-provider' }, t('providedBy'))))
          if (wide) {
            if (rowTarget !== null) return createPortal(anchor, rowTarget)
            return h('div', { className: 'dsi-indicator-wrap' }, anchor)
          }
          return h('div', { className: 'dsi-indicator-wrap dsi-indicator-rail-wrap' }, anchor)
        }

        ctx.slots.inject('settings.general.group.updates.item', () => ctx.slots.register({
          name: 'settings.general.group.updates.item',
          id: 'intel-updater-actions',
          order: 110,
          label: () => boundT('title'),
          locale: NS,
        }, UpdateActionItem))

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
