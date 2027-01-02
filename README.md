# DSH Intel Mac updater

为 DSH Desktop 的 Intel Mac（x86_64）构建提供自动更新。插件**启用时**会自动检查 `zzyyhshs/deepseek-harness`（可配置）的 GitHub Releases，并复用 DSH 原生的“更新渠道”设置：**正式版（stable）只接收正式版，开发版（develop）和已解锁的每日构建（nightly）包含 alpha 预发布版本**。发现符合条件的新版本后自动下载并校验 Intel x64 DMG，再在后台把替换应用准备好。准备完成后，“检查更新”按钮会变成 **“安装并重启”**。**只有点击这个按钮后才会真正安装**：安装助手立即请求 DSH 退出，替换已准备好的应用，并以干净的启动环境自动重新打开 DSH。没有符合条件的更新、或未处于检查/准备/可安装/失败状态时不显示侧栏入口。

此外，插件还可以更新**它自己**：在 **插件 → DSH Intel Mac 更新 → 设置** 中提供“检查插件更新”“更新插件”和默认关闭的“自动更新插件”。插件自更新来自 `zzyyhshs/dsh-intel-updater`（可配置）的 GitHub Releases，只替换插件文件并重新加载插件，不会退出或自动更新 DSH 应用。DSH 应用的更新渠道和版本信息位于 **设置 → 通用设置 → 版本与更新**。

## English summary

While enabled, this plugin checks GitHub Releases in `zzyyhshs/deepseek-harness` for newer Intel Mac DSH builds and reuses DSH’s native **Update channel** setting: **Stable** accepts only stable releases, while **Development** and unlocked **Nightly** include alpha prereleases. The plugin downloads and verifies the DMG and prepares the replacement app in the background without touching the installed app. Once preparation is complete, **Check for updates** becomes **Install and Restart**. Only clicking that button installs it: the helper immediately quits DSH, swaps in the prepared app, keeps a backup, and reopens DSH with a clean launch environment. The DSH app’s update channel and version information live under Settings → General → Version and updates. The plugin’s own update controls (**Check plugin updates**, **Update plugin**, and the default-off **Auto-update plugin** switch) live under Plugins → DSH Intel Mac updater → Settings and update only the plugin from `zzyyhshs/dsh-intel-updater` GitHub Releases, never the DSH app. Disabling the plugin stops checks, downloads, and preparation, removes its UI, and cancels prepared updates and helpers. Updates are unsigned and not notarized.

## 界面

- **设置 → 通用设置 → 版本与更新**（原生更新分组）：DSH 原生提供“更新渠道”（正式版 / 开发版 / 每日构建）、“当前版本”和更新检查等控件。本插件不再显示自己的大块更新信息面板，只在该分组的“当前版本”同一行右侧提供按钮和来源提示：
  - 插件在“当前版本”这一行右侧与版本号同行显示 **“检查更新”** 按钮；有准备好的新版时变为 **“安装并重启”**；检查/准备/安装中按钮禁用并显示进度文字；失败时标签变为 **“重试更新”**（错误详情在按钮提示中）。
  - 分隔线下方为独立提示区：左侧常驻显示最近一次检查结果（检查中、已是最新、发现新版本并下载、准备替换、已准备好、安装中、待重启、失败原因等），右侧显示来源提示：**更新由 DSH Intel Mac 更新插件提供**（品牌色纯文字，无浮岛背景）。
  - 版本筛选完全复用原生“更新渠道”：正式版（stable）只接受正式版；开发版（develop）和已解锁的每日构建（nightly）接受 alpha/beta/rc 预发布版本。切换原生渠道后插件会重新检查并按新渠道丢弃不符合条件的已下载/已准备预发布版本。
- **插件 → DSH Intel Mac 更新 → 设置**：插件自身的更新面板。显示当前插件版本、最新插件版本、插件更新状态，提供 **“检查插件更新”**、**“更新插件”** 按钮和默认关闭的 **“自动更新插件”** 开关。开关保存到 `pluginAutoUpdate` 并即时生效；开启后，后台定时检查发现新插件 Release 时会自动下载、备份、替换插件文件并请求插件管理器重载自身（无需更新 DSH 应用，也不会自动更新 DSH）。开启后也会立即触发一次检查。关闭时只做手动检查，点击“更新插件”才会替换并重载。
- 侧栏底部账号行：插件会隐藏 DSH 自带的更新指示器（以及侧栏折叠时的原生更新徽标），并通过 Portal 把插件自己的原生风格更新指示器放到账号行右侧的原生位置。检查/下载/准备/安装中显示对应进度并禁用；准备阶段会显示按准备进度填充的圆环（`prepareProgress`，不显示百分比文字），无法取得进度时回退为旋转指示器；准备好后显示 **“安装并重启”**（`relaunchAfterInstall: false` 时显示“安装更新”）；失败时显示 **“重试更新”** 与错误圆点；空闲或已是最新版本时不显示。鼠标悬停或键盘聚焦时显示浮层，包含当前操作说明和来源提示 **“更新由 DSH Intel Mac 更新插件提供”**。点击“安装并重启”后 DSH 随即请求退出；若当前有运行中的任务，DSH 可能先弹出退出确认。
- 空闲、已是最新版本或没有符合条件的更新时不显示侧栏入口；设置页中仍始终显示“检查更新”按钮和来源提示。当前更新渠道下没有更新的正式版（包括跳过预发布版本的情况）统一显示“已是最新版本”。

## 更新流程

1. 插件启用后延迟 `startupDelaySeconds`（默认 20 秒）做首次检查，之后每 `checkIntervalMinutes`（默认 60 分钟）检查一次。Release 列表使用 ETag 条件请求；插件优先使用环境变量 `GITHUB_TOKEN`/`GH_TOKEN`，或本机 `gh auth token`（认证后限额为每小时 5000 次，匿名仅 60 次）。
2. 只选择带 `deepseek-harness-<version>-mac-x64-unsigned.dmg`、`SHA256SUMS.txt` 和 `source.json` 的完整 Release，并要求 `source.json` 是 `darwin` / `x64` 且版本匹配。筛选规则跟随 DSH 原生“更新渠道”：`stable` 只接受正式版（版本号没有 `alpha`/`beta`/`rc` 等预发布后缀，且 GitHub Release 未标记为 prerelease）；`develop` 和已解锁的 `nightly` 接受预发布版本。读取自 `~/Library/Application Support/@deepseek-ai/dsh-desktop/desktop/settings.json`。
3. 发现比磁盘版本更新的 Release 后，自动下载到缓存并校验 SHA-256、应用版本、bundle ID 和 x86_64 架构。**不会自动安装或替换当前应用。**
4. 下载校验通过后，插件自动启动准备助手：把新应用复制到当前应用旁的隐藏目录 `.DSH-Update-<version>.app` 并再次校验。该阶段会分步写入进度（重新校验 DMG、挂载、校验源应用、复制、校验副本、发布），准备助手运行时客户端每秒读取一次状态并驱动侧栏进度圆环（界面只显示“正在准备更新…”，不显示百分比文字）；这个步骤只准备副本，不会替换 `/Applications/DeepSeek Harness.app`。准备完成后，“检查更新”按钮变为“安装并重启”。
5. 点击“安装并重启”按钮后，安装助手只做快速校验，**立即请求当前 DSH 退出**，随后等待 DSH 进程完全退出；然后原子替换已准备好的应用，把旧版本备份到 `backups/previous.app`，并自动重新打开新版本。点击后不再需要等待几十秒的复制过程；有活跃任务时，DSH 的退出确认可能让这一步多等一会儿。
6. 默认 `relaunchAfterInstall: true`：点击“安装并重启”后自动请求退出、替换并重新打开 DSH。该值只影响退出和重启时机；新版本仍会先在后台准备好。将其设为 `false` 时，点击“安装更新”后仍会启动安装助手，但需要手动退出 DSH，替换后不自动打开。
7. 只有版本号更高的 Release 才会下载/安装；相同版本不会重复安装。版本号比较遵循 SemVer，包括 `alpha`、`beta`、`rc` 预发布标识。

如果更新已经替换磁盘上的应用、但当前运行的仍是旧进程，页面会显示待重启状态。完整退出并重新打开 DSH 即可完成切换。**不要**在没有退出旧进程时再次点击更新。

## 自更新安全策略（向下兼容）

- 插件自更新只接受 **稳定版** 插件 Release（跳过 draft、GitHub prerelease 和带预发布后缀的版本号；`lib.js` 的 `pluginReleaseCandidate`）。
- 替换文件前会校验新包的 `engines.dsh` 是否满足 **当前运行中的 DSH 版本**（`lib.js` 的 `satisfiesRange`）；不满足则拒绝安装并保留旧版本，不会把不兼容的插件覆盖到旧 DSH 上。
- 重载插件后如果发现行被禁用或激活失败，会自动从本次更新创建的备份恢复旧插件文件并重新加载旧版本；恢复失败也会记录状态并保留备份。
- 云端兼容代理对预发布目标采取保守策略：只用精确的 `>=旧下界 <=目标预发布版本` 限定范围，不再把上界扩到下一个次版本；且为预发布目标生成的插件版本号只升 patch（未验证的正式版不会发布成高次版本号）。定时轮询默认只选择非 prerelease 标记的 DSH Release。

## DSH 兼容性自动化（GitHub Actions 云代理）

仓库包含一个定时运行的兼容性工作流 `.github/workflows/dsh-compat.yml`，用 GitHub 云端 Actions 托管插件的 DSH 版本适配任务：

- 每小时检查 `zzyyhshs/deepseek-harness` 的最新 Intel Mac Release（也可通过 Actions 手动 `workflow_dispatch` 指定 DSH 版本，或由上游通过 `repository_dispatch` 类型 `dsh-release` 触发）。
- 解析该 Release 的 `source.json` 版本，先按 `engines.dsh` 判断范围是否支持；再安装对应版本的 `@deepseek-ai/dsh` CLI，用真实 DSH 运行时执行 `dsh --profile compat --dump-config-schema` 冒烟检查，确认插件模块可加载且 `Config` schema 正常。
- 如果范围不支持，自动把 `engines.dsh` 扩展为覆盖新的次版本（例如 `>=0.4.0-rc.2 <0.6.0-0`）。
- 如果真实运行时冒烟失败，会调用一个 OpenAI 兼容的模型接口生成完整文件修复（需在仓库 Secrets 中配置 `AI_API_KEY`，在 Variables 中配置 `AI_API_URL`，可选 `AI_MODEL`；支持 `OPENAI_API_KEY` 和 `MODELS_API_URL`/`MODELS_API_KEY` 命名）。写入后重新执行静态校验（`node --check`、JSON 校验、中英文文案 key 一致性、`bash -n`）和真实运行时冒烟，最多尝试 2 次；失败时回滚所有改动。未配置 AI 密钥时跳过 AI 修复，只做确定性范围扩展与验证。
- 注意：GitHub Models 已于 2026-07-30 退役，不能再使用 `GITHUB_TOKEN` 的 `models: read` 权限调用它；应配置其他 OpenAI 兼容服务（例如 DeepSeek/OpenAI/Azure API）。
- 成功后自动增加插件版本号、更新 `index.js` 的 `USER_AGENT`、提交并推送 `main`、打 `v<version>` 标签并创建 GitHub Release，插件用户即可通过“检查插件更新/更新插件”或开启“自动更新插件”获得新版本。
- 基础检查与发版使用仓库默认的 `GITHUB_TOKEN`；AI 自动修复需要额外配置 `AI_API_KEY` 和 `AI_API_URL`（可选）。可通过手动运行并选择 `dry_run: true` 先只检查不改仓库；选择 `simulate_break: true` 可在临时副本中注入一个运行时报错，触发并观察云端 AI 修复流程（不提交、不发版）。
- 也可以即时触发：在 DSH 发布仓库（`zzyyhshs/deepseek-harness`）的工作流里可选配置 `COMPAT_DISPATCH_TOKEN`（能向本仓库发送 `repository_dispatch` 的 token）；配置后每次发布 Intel Mac Release 会立即触发本工作流，未配置时仍由每小时定时检查发现新版本。

相关脚本：

- `scripts/latest-dsh.mjs`：读取 DSH 仓库最新 Intel Mac Release 的 `source.json` 版本。
- `scripts/compat-check.mjs`：SemVer 范围判断与真实 DSH `--dump-config-schema` 冒烟检查。
- `scripts/compat-agent.mjs`：兼容性判定、范围扩展、OpenAI 兼容模型接口修复、静态校验、回滚与发布说明生成。

## 已验证版本声明

仓库根目录的 `dsh-compatibility.json` 声明插件已验证过的 DSH 版本，供用户和上游检查：

```json
{
  "schemaVersion": 1,
  "pluginVersion": "0.4.0",
  "enginesDsh": "^0.4.0-rc.2",
  "verifiedDshVersions": [
    { "version": "0.4.1-alpha.2", "pluginVersion": "0.4.0", "verifiedAt": "...", "dshCommit": "..." }
  ]
}
```

GitHub Actions 工作流在真实 DSH 运行时冒烟检查通过后，会通过 `scripts/compat-agent.mjs --dsh-version <版本> --record-only` 写入或更新该记录；如果文件内容没有变化则不产生提交。发生不兼容修复/版本升级时，新插件版本也会把自己的版本和兼容范围写入该文件，并随新版本一起发布。

## 配置

插件自更新相关配置：`pluginRepository`（默认 `zzyyhshs/dsh-intel-updater`）、`pluginAutoUpdate`（默认 `false`，可在插件详情页“设置”中即时切换）。DSH 应用是否接收预发布版本改由原生“更新渠道”设置控制，不再使用插件的 `useAlpha` 配置（旧配置字段会被忽略）。配置来自 profile 的插件行；本机通过 Plugins 页面安装的插件配置位于：

`$DSH_HOME/profiles/desktop/cordis.patch.yml`（通常为 `~/.dsh/profiles/desktop/cordis.patch.yml`）

在该文件顶层数组添加按 id 的覆盖（按 id 的覆盖会替换整段 config，所以请保留需要的全部字段）：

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

手动修改配置文件后，在 Plugins 页面关闭再启用该插件行，或完整重启 DSH，使配置重新组合。在“设置 → 通用设置 → 版本与更新”中切换原生“更新渠道”后，插件会即时感知并重新检查，无需重启。默认值：

| 配置 | 默认值 | 说明 |
| --- | --- | --- |
| `repository` | `zzyyhshs/deepseek-harness` | DSH 应用的 GitHub `owner/repo` |
| `pluginRepository` | `zzyyhshs/dsh-intel-updater` | 本插件自身的 GitHub `owner/repo` |
| `checkOnStartup` | `true` | 插件激活后是否延迟做首次检查 |
| `startupDelaySeconds` | `20` | 首次检查延迟 |
| `checkIntervalMinutes` | `60` | 自动检查间隔 |
| `relaunchAfterInstall` | `true` | 点击更新后是否立即请求退出、替换并自动重新打开 DSH；设为 false 则仅启动助手并等待手动退出 |
| `pluginAutoUpdate` | `false` | 是否自动更新插件本身；关闭时需点击“更新插件” |
| `appPath` | `''` | 留空时从正在运行的 `DeepSeek Harness.app` 自动推导 |

## 停用、取消与回滚

- **停用插件后不会自动更新。** 通过 Plugins 页面禁用或卸载时，插件会停止自动检查/下载/后台准备、移除其设置和侧栏按钮；若已有下载的 DMG、已准备的应用副本、准备助手或等待中的安装助手，也会取消并清理。点击“安装并重启”后默认会立即请求退出 DSH；若当前有运行中的任务，DSH 自己的退出确认可能先出现。
- 也可以通过智能体调用 `intel_updater_cancel` 取消已下载、准备中或已准备好的更新：它会停止准备/安装助手，删除缓存的 DMG 和已准备的应用副本。它不会改回已安装的应用；点击“检查更新”或下一次自动检查会重新下载并准备。
- 如果已经准备好更新，但没有点击“更新”就正常退出 DSH，已准备的应用副本会保留；下次启动后可直接点击“更新”。
- 把原生更新渠道切回“正式版”后会立即重新检查并丢弃已经下载/准备好的预发布更新；不会降级已经安装的版本（包括正在运行的 alpha/rc）。GitHub 上的预发布版本 Release 标记也会被跳过。
- 禁用或卸载插件前已经开始的安装助手会被取消；正常退出 DSH 时，已点击“更新”的安装助手会保留并在退出后完成替换和自动重新打开。
- 替换前会把原应用移到 `$DSH_HOME/plugin-data/dsh-intel-updater/backups/previous.app`。每次成功安装都会覆盖这个备份。没有自动回滚：如果新的未签名构建无法启动，请先退出 DSH，再把 `backups/previous.app` 手动移回 `/Applications/DeepSeek Harness.app`。
- 重新打开 DSH 时，助手会清除从当前 Host 环境继承的 `ELECTRON_RUN_AS_NODE` 等启动变量，避免新应用以 Node 模式启动后立刻退出；并会在日志中记录 `open` 的结果。
- 需要当前用户对 `DeepSeek Harness.app` 及其父目录有写权限；否则准备或替换会记录失败，当前应用保持不变。
- 更新包由仓库发布者构建并上传，**没有 Developer ID 签名、未公证**。校验和只能证明下载内容与该 Release 一致；请只使用你信任的仓库。下载请求会访问 GitHub API 和 GitHub Release 资产。
- GitHub API 有速率限制：匿名请求每小时仅 60 次（共享 IP 下更容易耗尽），认证后为 5000 次/小时。插件会在遇到限流时记录可重试时间，并在冷却期内直接使用本地 Release 缓存，不再重复发出会失败的请求；自动检查会跳过冷却期，手动“检查更新”仍会立即尝试。若长时间频繁限流，请配置 `GITHUB_TOKEN`（或 `GH_TOKEN`）环境变量，或保证 `gh auth token` 可用。

## 智能体工具

这些工具由模型在对话中调用，不等同于“版本与更新”分组里的“检查更新”按钮或“安装并重启”按钮：

- `intel_updater_status`：查看运行版本、磁盘版本、待重启状态、当前是否包含预发布版本、最新 Release、下载/准备状态、助手进程、备份路径和上次安装结果。
- `intel_updater_check`：立即检查，并按 DSH 原生“更新渠道”设置筛选版本；随后自动下载、校验、在后台准备替换应用。不会安装或退出 DSH。
- `intel_updater_cancel`：停止准备/安装助手，删除已下载的 DMG 和已准备的应用副本，并抑制该版本的自动重试。
- `intel_updater_plugin_check`：检查 `pluginRepository` 是否有更新版本的插件；开启 `pluginAutoUpdate` 时也会自动安装。
- `intel_updater_plugin_update`：下载并安装最新稳定版插件，备份旧插件文件并重新加载插件；不会更新或退出 DSH 应用。

## 状态与日志

位置：`$DSH_HOME/plugin-data/dsh-intel-updater`（通常 `~/.dsh/plugin-data/dsh-intel-updater`）。

- `state.json`：最近检查、待重启、已下载/安装状态、准备助手 PID。
- `prepare-progress.json`：准备助手写入的当前阶段和进度百分比（0–100），仅准备助手运行时有效。
- `update.log`：插件检查、准备与安装助手日志。
- `last-prepare.log`：准备助手最后一次结果。
- `last-apply.log`：安装助手最后一次安装结果。
- `backups/previous.app`：上一个版本的应用备份。
- `releases-cache.json`：DSH 应用的 GitHub Release 列表 ETag 缓存。
- `plugin-releases-cache.json`：插件自身 GitHub Release 列表 ETag 缓存。
- `plugin-downloads/`、`plugin-backups/`：插件自更新下载与备份（`.git` 始终保留在插件目录中）。

仅支持 macOS x64（Intel）。其他平台或非 Desktop 环境不会自动更新。
