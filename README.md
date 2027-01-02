# DSH Intel Mac 更新插件

中文 | [English](README.en.md)

这是 DSH Desktop 的 Intel Mac（x86_64）更新插件。它复用 DSH 原生“更新渠道”，自动检查、下载并准备新版本；**只有你点击“安装并重启”后才会真正替换当前应用**。

![更新插件在侧栏账号行中的入口](docs/images/sidebar-account-row.png)

## 它做了什么

- 启用后自动检查 `zzyyhshs/deepseek-harness`（可配置）的 GitHub Releases。
- 使用 DSH 原生“更新渠道”设置：正式版只接收正式版；开发版和已解锁的每日构建包含预发布版本。
- 下载并校验 Intel x64 安装包，在后台把新应用副本准备好；**不会直接改动当前应用**。
- 准备好后，“检查更新”按钮会变成“安装并重启”。点击后才会退出 DSH、替换应用、备份旧版本并重新打开。
- 插件也能更新自己，入口在 **插件 → DSH Intel Mac 更新 → 设置**；插件自更新不会更新或退出 DSH 应用。

## 界面

### 设置 → 通用设置 → 版本与更新

![设置页中的更新按钮和结果提示](docs/images/settings-updates.png)

“当前版本”同一行右侧是插件提供的按钮：

- 普通状态：**检查更新**。
- 检查、准备或安装中：按钮禁用，并显示对应状态；准备阶段圆环会按真实进度填充，文字仍只显示“正在准备更新…”。
- 已有准备好的版本：**安装并重启**（关闭自动重启时显示“安装更新”）。
- 出错时：**重试更新**，错误详情放在按钮的悬浮提示中。

分隔线下方左侧显示最近一次检查结果（如“已是最新版本…”“新版本 … 已准备好，可安装并重启。”），右侧显示来源提示：**更新由 DSH Intel Mac 更新插件提供**。

切换原生“更新渠道”后插件会自动重新检查；如果已下载或准备好的版本不符合新渠道，会被清理并重新判断。

### 侧栏账号行

![鼠标悬停在更新按钮上显示的浮层](docs/images/sidebar-tooltip.png)

插件会隐藏 DSH 自带的更新指示器，并在侧栏底部账号行右侧显示自己的更新按钮：

- 准备中显示按进度填充的圆环和“正在准备更新…”。
- 准备好后显示“安装并重启”；失败时显示“重试更新”和错误圆点。
- 鼠标悬停或键盘聚焦时显示浮层，包含操作说明和“更新由 DSH Intel Mac 更新插件提供”。
- 空闲、已是最新版本或没有符合条件的更新时不显示入口；设置页中仍保留按钮和提示。

### 插件自身更新

**插件 → DSH Intel Mac 更新 → 设置** 中有“检查插件更新”“更新插件”和默认关闭的“自动更新插件”：

- 插件自更新来自 `zzyyhshs/dsh-intel-updater`（可配置）的 GitHub Releases，只替换插件自身并重新加载，不会更新 DSH 应用。
- 开启“自动更新插件”后，后台检查发现新版本会自动下载、替换并重载插件。
- 关闭时，点击“更新插件”才会替换并重载。

## 更新流程

1. 插件启用后，等待 `startupDelaySeconds`（默认 20 秒）做首次检查，之后每隔 `checkIntervalMinutes`（默认 60 分钟）检查一次。
2. 按 DSH 原生“更新渠道”筛选版本：正式版只接受正式版；开发版和已解锁的每日构建接受 alpha/beta/rc 预发布版本。
3. 只选择包含 Intel x64 DMG、校验文件和 `source.json` 的完整 Release，并核对版本、bundle ID 和 x86_64 架构。
4. 下载后校验 SHA-256，然后在后台把新应用复制到当前应用旁的 `.DSH-Update-<version>.app` 并再次校验。复制期间会不断更新进度，侧栏圆环据此填充。
5. 点击“安装并重启”后，安装助手先请求 DSH 退出；待 DSH 完全退出后替换应用，把旧版本备份到 `backups/previous.app`，再重新打开新版本。
6. 若当前运行的仍是旧进程而磁盘上的应用已经更新，界面会提示待重启；完整退出并重新打开 DSH 即可。

更新包由仓库发布者构建上传，**没有 Developer ID 签名，也未公证**。请只使用你信任的仓库。详见下方“安全与回滚”。

## 安全与回滚

- 安装前不会改动当前应用；只有点击“安装并重启”后才会替换。
- 替换前会把原应用备份到 `$DSH_HOME/plugin-data/dsh-intel-updater/backups/previous.app`，每次成功安装都会覆盖这个备份。
- 没有自动回滚：如果新版本无法启动，请先退出 DSH，再把 `backups/previous.app` 手动移回 `/Applications/DeepSeek Harness.app`。
- 插件自更新只接受稳定版插件，并检查新插件是否兼容当前运行的 DSH 版本；不兼容会拒绝安装并保留旧版本。重载失败时会尝试从备份恢复旧插件。
- 需要当前用户对 `DeepSeek Harness.app` 及其父目录有写权限；否则准备或替换会失败并记录日志，当前应用不变。
- 更新助手重新打开 DSH 时会清除 `ELECTRON_RUN_AS_NODE` 等从当前 Host 继承的启动变量，避免新应用以 Node 模式启动后立刻退出。
- 若 GitHub API 限流，插件会记录可重试时间；冷却期内自动检查跳过，使用本地缓存，手动“检查更新”仍会立即尝试。配置 `GITHUB_TOKEN`/`GH_TOKEN` 环境变量或让 `gh auth token` 可用可提高限额。

## 停用与取消

- 在 Plugins 页面停用或卸载插件后，插件停止自动检查、下载和后台准备，移除设置与侧栏入口，并清理已下载的 DMG、已准备的应用副本以及运行中的助手。
- 已准备好但未点击“更新”就正常退出 DSH 时，准备副本会保留，下次启动后可直接安装。
- 把原生更新渠道切回“正式版”后，已经下载或准备好的预发布版本会被丢弃；不会降级已经安装的版本。
- 退出 DSH 时，已经启动的安装助手会完成替换并重新打开新版本。
- 也可以让智能体调用 `intel_updater_cancel` 取消已下载、准备中或已准备好的更新；它不会恢复或改动当前应用。

## 智能体工具

这些工具由模型在对话中调用，**不是**界面上的“检查更新”或“安装并重启”按钮：

| 工具 | 作用 |
| --- | --- |
| `intel_updater_status` | 查看运行版本、磁盘版本、待重启状态、更新渠道、最新 Release、下载/准备状态、助手进程、备份路径和上次安装结果。 |
| `intel_updater_check` | 立即检查并按原生渠道筛选；随后下载、校验并在后台准备，但不会安装或退出 DSH。 |
| `intel_updater_cancel` | 停止准备/安装助手，删除已下载的 DMG 和已准备的副本，并跳过该版本的自动重试。 |
| `intel_updater_plugin_check` | 检查插件自身是否有更新版本。 |
| `intel_updater_plugin_update` | 下载并安装最新稳定版插件，备份旧文件并重新加载；不会更新或退出 DSH 应用。 |

## 配置

配置文件位于 `$DSH_HOME/profiles/desktop/cordis.patch.yml`（通常为 `~/.dsh/profiles/desktop/cordis.patch.yml`）。在顶层数组中按下面的方式覆盖配置；按 id 的覆盖会替换整段 config，请保留需要的全部字段：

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

手动修改后，在 Plugins 页面关闭再启用插件，或完整重启 DSH。原生“更新渠道”可在界面中直接切换，插件会即时感知，无需重启。

| 配置 | 默认值 | 说明 |
| --- | --- | --- |
| `repository` | `zzyyhshs/deepseek-harness` | 提供 DSH 应用的 GitHub 仓库（`owner/repo`） |
| `pluginRepository` | `zzyyhshs/dsh-intel-updater` | 提供本插件的 GitHub 仓库（`owner/repo`） |
| `checkOnStartup` | `true` | 插件启用后是否延迟做首次检查 |
| `startupDelaySeconds` | `20` | 首次检查延迟秒数 |
| `checkIntervalMinutes` | `60` | 自动检查间隔分钟数 |
| `relaunchAfterInstall` | `true` | 点击更新后是否立即退出、替换并自动重启；设为 `false` 时只启动助手，等待手动退出，替换后不自动打开 |
| `pluginAutoUpdate` | `false` | 是否自动更新插件本身；关闭时需点击“更新插件” |
| `appPath` | `''` | 留空时自动使用正在运行的 `DeepSeek Harness.app` |

## 状态与日志

位置：`$DSH_HOME/plugin-data/dsh-intel-updater`（通常为 `~/.dsh/plugin-data/dsh-intel-updater`）。

| 文件/目录 | 用途 |
| --- | --- |
| `state.json` | 最近检查、待重启、已下载/安装状态和助手 PID |
| `prepare-progress.json` | 准备中的阶段和进度百分比；仅准备助手运行时存在 |
| `update.log` | 检查、准备与安装日志 |
| `last-prepare.log` | 准备助手的最后一次结果 |
| `last-apply.log` | 安装助手的最后一次结果 |
| `backups/previous.app` | 上一个版本的应用备份 |
| `releases-cache.json`、`plugin-releases-cache.json` | Release 列表缓存 |
| `plugin-downloads/`、`plugin-backups/` | 插件自更新的下载与备份 |

## 开发者说明

以下内容面向维护仓库和自动化流程的人，普通用户可跳过。

### 自动适配工作流

`.github/workflows/dsh-compat.yml` 每小时检查 DSH 最新 Intel Mac Release，并执行：

- 静态范围检查，确认插件声明支持运行的 DSH 版本。
- 用真实 DSH 运行时执行 `dsh --profile compat --dump-config-schema`，验证插件可加载且 `Config` 有效。
- 不兼容时自动放宽 `engines.dsh` 范围；如配置了 OpenAI 兼容模型接口，可生成修复并重新验证（最多 2 次，失败会回滚）。
- 通过后递增插件版本、更新 `USER_AGENT`、推送 `main`，并创建 `v<version>` 标签和 GitHub Release。

可选手动运行参数：`dry_run` 只检查不改仓库；`simulate_break` 在临时副本中注入报错，用来测试 AI 修复流程；`probe_ai` 用于验证模型接口配置。

AI 修复需要仓库 Secrets 中的 `AI_API_KEY`（或 `OPENAI_API_KEY`）和 Variables 中的 `AI_API_URL`，可选 `AI_MODEL`。未配置 AI 时只做确定性的范围扩展和验证。上游发布仓库也可配置 token 通过 `repository_dispatch` 事件 `dsh-release` 立即触发本工作流。

### 已验证版本记录

根目录的 `dsh-compatibility.json` 记录插件验证过的 DSH 版本，字段包括 `schemaVersion`、`pluginVersion`、`enginesDsh` 和 `verifiedDshVersions`。真实运行时检查通过后，工作流通过 `scripts/compat-agent.mjs --dsh-version <版本> --record-only` 更新记录。

### 相关脚本

- `scripts/latest-dsh.mjs`：读取 DSH 仓库最新 Intel Mac Release 的版本。
- `scripts/compat-check.mjs`：SemVer 范围判断和真实 DSH 冒烟检查。
- `scripts/compat-agent.mjs`：兼容性判定、范围扩展、修复验证、回滚和发布信息生成。

### 版本要求

- 仅支持 macOS x64（Intel）上的 DSH Desktop。
- 当前插件版本为 `0.4.0`，`engines.dsh` 为 `^0.4.0-rc.2`。
