# DSH Intel Mac updater

为 DSH Desktop 的 Intel Mac（x86_64）构建提供自动更新。插件**启用时**会自动检查 `zzyyhshs/deepseek-harness`（可配置）的 GitHub Releases，发现新版本后自动下载并校验 Intel x64 DMG；校验完成后，左下角才显示带图标的 **“更新”** 按钮。**只有点击“更新”按钮后才会安装**：后台助手暂存新应用后自动请求 DSH 退出，替换应用并自动重新打开。没有新版本时，不显示左下角更新按钮。

## English summary

While enabled, this plugin checks GitHub Releases in `zzyyhshs/deepseek-harness` for newer Intel Mac DSH builds, automatically downloads and verifies the DMG, and then shows an **Update** button in the sidebar. Only clicking Update starts installation; by default the helper quits DSH, replaces the app, and reopens it automatically. The Settings page “DSH updates” provides a manual **Check for updates** button. Disabling the plugin stops automatic checking/downloading, removes its UI, and cancels a staged update or waiting helper. Updates are unsigned and not notarized.

## 界面

- 左下角 **设置 → DSH 更新**：显示正在运行版本、磁盘上的应用版本、最新 Release 和当前状态，并提供 **“检查更新”** 按钮。点击后会立即检查，并在有新版本时自动下载、校验（不会安装）。该页面没有“自动更新”开关；启用插件本身即表示自动检查和自动下载已开启，停用插件即停止。
- 左下角侧栏底部：当插件已启用、新版本已下载并校验完成且尚未开始安装时，会出现带图标的 **“更新”** 按钮。点击后启动安装助手；助手暂存新应用后精确请求 DSH 退出，替换并自动重新打开新版本。安装请求开始后按钮隐藏。
- 没有新版本、下载尚未完成、更新已开始安装，或已安装待重启时，左下角不显示“更新”按钮。

## 更新流程

1. 插件启用后延迟 `startupDelaySeconds`（默认 20 秒）做首次检查，之后每 `checkIntervalMinutes`（默认 60 分钟）检查一次。Release 列表使用 ETag 条件请求，减少匿名 GitHub API 配额消耗。
2. 只选择带 `deepseek-harness-<version>-mac-x64-unsigned.dmg`、`SHA256SUMS.txt` 和 `source.json` 的完整 Release，并要求 `source.json` 是 `darwin` / `x64` 且版本匹配。
3. 发现比磁盘版本更新的 Release 后，自动下载到缓存并校验 SHA-256、应用版本、bundle ID 和 x86_64 架构。**不会自动安装。**
4. 校验通过后，左下角出现“更新”按钮。点击后启动后台助手；它先把新应用暂存到原应用旁，请求当前 DSH 退出，再原子替换应用并保留上一版本备份。默认随后自动重新打开 DSH。
5. 默认 `relaunchAfterInstall: true`：点击“更新”后助手会自动请求退出、替换并重新打开 DSH。将其设为 `false` 时，点击更新仍会启动助手，但需要手动退出 DSH，替换后不自动打开。
6. 只有版本号更高的 Release 才会下载/安装；相同版本不会重复安装。版本号比较遵循 SemVer，包括 `alpha`、`beta`、`rc` 预发布标识。

如果更新已经替换磁盘上的应用、但当前运行的仍是旧进程，页面会显示待重启状态。完整退出并重新打开 DSH 即可完成切换。**不要**在没有退出旧进程时再次点击更新。

## 配置

插件没有自动更新开关，也没有独立的设置表单。配置来自 profile 的插件行；本机通过 Plugins 页面安装的插件配置位于：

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
    appPath: ''
```

修改后，在 Plugins 页面关闭再启用该插件行，或完整重启 DSH，使配置重新组合。默认值：

| 配置 | 默认值 | 说明 |
| --- | --- | --- |
| `repository` | `zzyyhshs/deepseek-harness` | GitHub `owner/repo` |
| `checkOnStartup` | `true` | 插件激活后是否延迟做首次检查 |
| `startupDelaySeconds` | `20` | 首次检查延迟 |
| `checkIntervalMinutes` | `60` | 自动检查间隔 |
| `relaunchAfterInstall` | `true` | 点击更新后是否自动退出并重新打开 DSH；设为 false 则仅启动助手并等待手动退出 |
| `appPath` | `''` | 留空时从正在运行的 `DeepSeek Harness.app` 自动推导 |

## 停用、取消与回滚

- **停用插件后不会自动更新。** 通过 Plugins 页面禁用或卸载时，插件会停止自动检查/下载、移除其设置和侧栏按钮；若已有已下载的更新或等待中的安装助手，也会取消助手并删除暂存的 DMG。点击“更新”后默认会自动退出 DSH；若当前有运行中的任务，DSH 自己的退出确认可能先出现。
- 也可以通过智能体调用 `intel_updater_cancel` 取消已下载/等待中的更新。它不会改回已安装的应用；点击“检查更新”或下一次自动检查会重新下载。
- 禁用或卸载插件前已经开始的安装助手会被取消；正常退出 DSH 时，已点击“更新”的安装助手会保留并在退出后完成替换。
- 替换前会把原应用移到 `$DSH_HOME/plugin-data/dsh-intel-updater/backups/previous.app`。每次成功安装都会覆盖这个备份。没有自动回滚：如果新的未签名构建无法启动，请先退出 DSH，再把 `backups/previous.app` 手动移回 `/Applications/DeepSeek Harness.app`。
- 需要当前用户对 `DeepSeek Harness.app` 及其父目录有写权限；否则助手会记录失败，当前应用保持不变。
- 更新包由仓库发布者构建并上传，**没有 Developer ID 签名、未公证**。校验和只能证明下载内容与该 Release 一致；请只使用你信任的仓库。下载请求会访问 GitHub API 和 GitHub Release 资产。
- 匿名 GitHub API 有速率限制（共享 IP 下可能遇到）；插件会在状态中显示可重试时间。

## 智能体工具

这些工具由模型在对话中调用，不等同于设置页面的“检查更新”按钮或左下角“更新”按钮：

- `intel_updater_status`：查看运行版本、磁盘版本、待重启状态、最新 Release、已下载更新、助手进程、备份路径和上次安装结果。
- `intel_updater_check`：立即检查并自动下载/校验新版本；不会安装。
- `intel_updater_cancel`：停止等待中的安装助手，删除已下载的 DMG，并抑制该版本的自动重试。

## 状态与日志

位置：`$DSH_HOME/plugin-data/dsh-intel-updater`（通常 `~/.dsh/plugin-data/dsh-intel-updater`）。

- `state.json`：最近检查、待重启、已下载/安装状态。
- `update.log`：插件检查与助手日志。
- `last-apply.log`：助手最后一次安装结果。
- `backups/previous.app`：上一个版本的应用备份。
- `releases-cache.json`：GitHub Release 列表的 ETag 缓存。

仅支持 macOS x64（Intel）。其他平台或非 Desktop 环境不会自动更新。
