# DSH Intel Mac updater

为 DSH Desktop 的 Intel Mac（x86_64）构建提供自动更新。插件**启用时**会自动检查 `zzyyhshs/deepseek-harness`（可配置）的 GitHub Releases，**默认只考虑正式版，跳过 alpha、beta、rc 等预发布版本**；可在设置中开启“使用 Alpha 版本”。发现符合条件的新版本后自动下载并校验 Intel x64 DMG，再在后台把替换应用准备好。**默认关闭“自动更新”**：准备完成后左下角出现带图标的 **“更新”** 按钮，点击后立即请求 DSH 退出、替换应用并自动重新打开；**开启“自动更新”后**，更新准备好的瞬间会自动退出 DSH、安装并重启。没有符合条件的更新时不显示更新按钮。

## English summary

While enabled, this plugin checks GitHub Releases in `zzyyhshs/deepseek-harness` for newer Intel Mac DSH builds. By default only stable releases are considered; alpha, beta, and rc prereleases are skipped unless **Use alpha versions** is enabled. The plugin downloads and verifies the DMG and prepares the replacement app in the background without touching the installed app. With **Automatic update** off (default), an **Update** button appears once preparation is complete and clicking it immediately quits DSH, installs the prepared app, and reopens it. With **Automatic update** on, the prepared update is installed and DSH restarts automatically as soon as it is ready. The Settings page “DSH updates” provides a manual **Check for updates** button plus the alpha and automatic-update switches. Disabling the plugin stops checks, downloads, and preparation, removes its UI, and cancels prepared updates and helpers. Updates are unsigned and not notarized.

## 界面

- 左下角 **设置 → DSH 更新**：显示正在运行版本、磁盘上的应用版本、最新 Release 和当前状态，并提供 **“检查更新”** 按钮、**“使用 Alpha 版本”** 开关和 **“自动更新”** 开关。两个开关都保存到 profile 配置并即时生效。默认关闭“自动更新”；关闭时更新准备好后等待点击“更新”；开启后更新准备好的瞬间会自动请求 DSH 退出、安装并重启（有活跃任务时可能先弹退出确认）。点击“检查更新”后会立即检查，并在有新版本时自动下载、校验、准备替换应用（即使“自动更新”关闭也不会自动安装）。新版本下载后、替换应用准备完成前，状态会显示“正在后台准备…”，此时左下角暂不显示“更新”按钮。
- 左下角侧栏底部：当插件已启用、新版本已经准备好、尚未开始安装且没有待重启更新时，会出现带图标的 **“更新”** 按钮。点击后按钮会保持显示为“正在更新…”，并带加载指示；DSH 随即请求退出。若当前有运行中的任务，DSH 可能先弹出退出确认，需要确认后助手才能继续替换并重启。
- 没有符合条件的更新、下载尚未完成、后台准备尚未完成、更新已开始安装，或已安装待重启时，左下角不会显示可点击的“更新”按钮。没有正式版可更新但存在被跳过的预发布版本时，状态会明确显示已跳过预发布版本。

## 更新流程

1. 插件启用后延迟 `startupDelaySeconds`（默认 20 秒）做首次检查，之后每 `checkIntervalMinutes`（默认 60 分钟）检查一次。Release 列表使用 ETag 条件请求，减少匿名 GitHub API 配额消耗。
2. 只选择带 `deepseek-harness-<version>-mac-x64-unsigned.dmg`、`SHA256SUMS.txt` 和 `source.json` 的完整 Release，并要求 `source.json` 是 `darwin` / `x64` 且版本匹配。`useAlpha` 关闭时只接受正式版（版本号没有 `alpha`/`beta`/`rc` 等预发布后缀，且 GitHub Release 未标记为 prerelease）；开启时不跳过预发布版本。
3. 发现比磁盘版本更新的 Release 后，自动下载到缓存并校验 SHA-256、应用版本、bundle ID 和 x86_64 架构。**不会自动安装或替换当前应用。**
4. 下载校验通过后，插件自动启动准备助手：把新应用复制到当前应用旁的隐藏目录 `.DSH-Update-<version>.app` 并再次校验。这个步骤只准备副本，不会替换 `/Applications/DeepSeek Harness.app`。准备完成后，左下角出现“更新”按钮。
5. “自动更新”关闭时，点击“更新”按钮后，安装助手只做快速校验，**立即请求当前 DSH 退出**，随后等待 DSH 进程完全退出；然后原子替换已准备好的应用，把旧版本备份到 `backups/previous.app`，并自动重新打开新版本。点击后不再需要等待几十秒的复制过程；有活跃任务时，DSH 的退出确认可能让这一步多等一会儿。
6. “自动更新”开启时，插件在后台准备完成后自动执行上一步的安装和重启，无需点击“更新”。如果当前有活跃任务，DSH 的退出确认可能先出现，助手会等待确认后继续。
7. 默认 `relaunchAfterInstall: true`：安装助手完成替换后自动重新打开 DSH。该值只影响退出和重启时机；将其设为 `false` 时，安装需要手动退出 DSH，替换后不自动打开。
8. 只有版本号更高的 Release 才会下载/安装；相同版本不会重复安装。版本号比较遵循 SemVer，包括 `alpha`、`beta`、`rc` 预发布标识。

如果更新已经替换磁盘上的应用、但当前运行的仍是旧进程，页面会显示待重启状态。完整退出并重新打开 DSH 即可完成切换。**不要**在没有退出旧进程时再次点击更新。

## 配置

插件的更新策略选项有 `useAlpha`（“使用 Alpha 版本”，默认 `false`）和 `autoUpdate`（“自动更新”，默认 `false`）；都可在设置页即时切换，也可直接修改 profile 配置。配置来自 profile 的插件行；本机通过 Plugins 页面安装的插件配置位于：

`$DSH_HOME/profiles/desktop/cordis.patch.yml`（通常为 `~/.dsh/profiles/desktop/cordis.patch.yml`）

在该文件顶层数组添加按 id 的覆盖（按 id 的覆盖会替换整段 config，所以请保留需要的全部字段）：

```yaml
- id: dsh-intel-updater
  name: "@local/dsh-intel-updater"
  config:
    repository: zzyyhshs/deepseek-harness
    checkOnStartup: true
    startupDelaySeconds: 20
    checkIntervalMinutes: 60
    relaunchAfterInstall: true
    useAlpha: false
    autoUpdate: false
    appPath: ''
```

手动修改配置文件后，在 Plugins 页面关闭再启用该插件行，或完整重启 DSH，使配置重新组合。在“DSH 更新”页切换“使用 Alpha 版本”会即时保存并生效，无需重启。默认值：

| 配置 | 默认值 | 说明 |
| --- | --- | --- |
| `repository` | `zzyyhshs/deepseek-harness` | GitHub `owner/repo` |
| `checkOnStartup` | `true` | 插件激活后是否延迟做首次检查 |
| `startupDelaySeconds` | `20` | 首次检查延迟 |
| `checkIntervalMinutes` | `60` | 自动检查间隔 |
| `relaunchAfterInstall` | `true` | 点击更新后是否立即请求退出、替换并自动重新打开 DSH；设为 false 则仅启动助手并等待手动退出 |
| `useAlpha` | `false` | 是否包含 alpha、beta、rc 等预发布版本；关闭时只考虑正式版 |
| `autoUpdate` | `false` | 是否在更新准备好后自动安装并重启 DSH；关闭时等待点击“更新” |
| `appPath` | `''` | 留空时从正在运行的 `DeepSeek Harness.app` 自动推导 |

## 停用、取消与回滚

- **停用插件后不会自动更新。** 通过 Plugins 页面禁用或卸载时，插件会停止自动检查/下载/后台准备、移除其设置和侧栏按钮；若已有下载的 DMG、已准备的应用副本、准备助手或等待中的安装助手，也会取消并清理。点击“更新”后默认会立即请求退出 DSH；若当前有运行中的任务，DSH 自己的退出确认可能先出现。
- 也可以通过智能体调用 `intel_updater_cancel` 取消已下载、准备中或已准备好的更新：它会停止准备/安装助手，删除缓存的 DMG 和已准备的应用副本。它不会改回已安装的应用；点击“检查更新”或下一次自动检查会重新下载并准备。
- 如果已经准备好更新，但没有点击“更新”就正常退出 DSH，已准备的应用副本会保留；下次启动后可直接点击“更新”。
- 开启“自动更新”后，插件每 5 秒检查一次是否已有准备好的更新并自动触发安装；关闭后不会自动安装，已准备好的更新继续等待点击“更新”。
- 关闭“使用 Alpha 版本”后会立即重新检查并丢弃已经下载/准备好的预发布更新；不会降级已经安装的版本（包括正在运行的 alpha/rc）。GitHub 上的预发布版本 Release 标记也会在关闭时被跳过。
- 禁用或卸载插件前已经开始的安装助手会被取消；正常退出 DSH 时，已点击“更新”的安装助手会保留并在退出后完成替换和自动重新打开。
- 替换前会把原应用移到 `$DSH_HOME/plugin-data/dsh-intel-updater/backups/previous.app`。每次成功安装都会覆盖这个备份。没有自动回滚：如果新的未签名构建无法启动，请先退出 DSH，再把 `backups/previous.app` 手动移回 `/Applications/DeepSeek Harness.app`。
- 重新打开 DSH 时，助手会清除从当前 Host 环境继承的 `ELECTRON_RUN_AS_NODE` 等启动变量，避免新应用以 Node 模式启动后立刻退出；并会在日志中记录 `open` 的结果。
- 需要当前用户对 `DeepSeek Harness.app` 及其父目录有写权限；否则准备或替换会记录失败，当前应用保持不变。
- 更新包由仓库发布者构建并上传，**没有 Developer ID 签名、未公证**。校验和只能证明下载内容与该 Release 一致；请只使用你信任的仓库。下载请求会访问 GitHub API 和 GitHub Release 资产。
- 匿名 GitHub API 有速率限制（共享 IP 下可能遇到）；插件会在状态中显示可重试时间。

## 智能体工具

这些工具由模型在对话中调用，不等同于设置页面的“检查更新”按钮或左下角“更新”按钮：

- `intel_updater_status`：查看运行版本、磁盘版本、待重启状态、是否包含预发布版本、是否开启自动更新、最新 Release、下载/准备状态、助手进程、备份路径和上次安装结果。
- `intel_updater_check`：立即检查，并按当前 `useAlpha` 设置筛选版本；随后自动下载、校验、在后台准备替换应用。不会安装或退出 DSH（即使开启自动更新，也由自动更新流程在准备完成后执行安装）。
- `intel_updater_cancel`：停止准备/安装助手，删除已下载的 DMG 和已准备的应用副本，并抑制该版本的自动重试。

## 状态与日志

位置：`$DSH_HOME/plugin-data/dsh-intel-updater`（通常 `~/.dsh/plugin-data/dsh-intel-updater`）。

- `state.json`：最近检查、待重启、已下载/安装状态、准备助手 PID。
- `update.log`：插件检查、准备与安装助手日志。
- `last-prepare.log`：准备助手最后一次结果。
- `last-apply.log`：安装助手最后一次安装结果。
- `backups/previous.app`：上一个版本的应用备份。
- `releases-cache.json`：GitHub Release 列表的 ETag 缓存。

仅支持 macOS x64（Intel）。其他平台或非 Desktop 环境不会自动更新。
