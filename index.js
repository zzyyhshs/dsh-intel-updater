/**
 * DSH Intel updater plugin.
 *
 * Checks GitHub Releases for a newer Intel x64 DMG, downloads and verifies it,
 * and stages a detached helper that installs it after the current DSH app exits.
 * All state stays under $DSH_HOME/plugin-data/dsh-intel-updater.
 */

import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { appendFile, chmod, cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { candidateFromRelease, compareVersions, isNewerVersion, isPrereleaseVersion, latestPluginRelease, parseChecksums, satisfiesRange, sourceForIntelDmg } from './lib.js'

export const name = 'dsh-intel-updater'
export const inject = ['tools']

const execFileAsync = promisify(execFile)
const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url))
const USER_AGENT = 'dsh-intel-updater/0.5.0'
const PLUGIN_PACKAGE_NAME = '@local/dsh-intel-updater'
const PLUGIN_REQUIRED_FILES = [
  'index.js',
  'client.js',
  'lib.js',
  'apply-update.sh',
  'package.json',
  'cordis.patch.yml',
  'locale/en.json',
  'locale/zh.json',
]
const DEFAULT_CONFIG = Object.freeze({
  repository: 'zzyyhshs/deepseek-harness',
  pluginRepository: 'zzyyhshs/dsh-intel-updater',
  checkOnStartup: true,
  startupDelaySeconds: 20,
  checkIntervalMinutes: 60,
  relaunchAfterInstall: true,
  pluginAutoUpdate: false,
  appPath: '',
})
const CHECKER_INTERVAL_LIMIT_MS = 28 * 24 * 60 * 60 * 1000
const STATE_BASELINE = Symbol('dshIntelUpdaterStateBaseline')

async function resolveSchemaFactory() {
  try {
    const { createRequire } = await import('node:module')
    const anchor = typeof process.argv[1] === 'string' && process.argv[1] !== '' ? process.argv[1] : process.execPath
    const factory = createRequire(anchor)('@deepseek-ai/schemastery')
    if (factory !== null && factory !== undefined && typeof factory.object === 'function') return factory
  } catch {
    // Fall through to the loader-provided module lookup.
  }
  try {
    const module = await import('@deepseek-ai/schemastery')
    const factory = module?.default ?? module?.Schema ?? null
    if (factory !== null && factory !== undefined && typeof factory.object === 'function') return factory
  } catch {
    // The plugin still works without a schema; its configuration remains raw.
  }
  return null
}

const SchemaFactory = await resolveSchemaFactory()

/** Validated plugin configuration; `pluginAutoUpdate` is volatile so switches apply live. */
export const Config = SchemaFactory === null ? undefined : SchemaFactory.object({
  repository: SchemaFactory.string().default(DEFAULT_CONFIG.repository),
  pluginRepository: SchemaFactory.string().default(DEFAULT_CONFIG.pluginRepository),
  checkOnStartup: SchemaFactory.boolean().default(DEFAULT_CONFIG.checkOnStartup),
  startupDelaySeconds: SchemaFactory.number().default(DEFAULT_CONFIG.startupDelaySeconds),
  checkIntervalMinutes: SchemaFactory.number().default(DEFAULT_CONFIG.checkIntervalMinutes),
  relaunchAfterInstall: SchemaFactory.boolean().default(DEFAULT_CONFIG.relaunchAfterInstall),
  pluginAutoUpdate: SchemaFactory.boolean().default(DEFAULT_CONFIG.pluginAutoUpdate).volatile(),
  appPath: SchemaFactory.string().default(DEFAULT_CONFIG.appPath),
})

function isoNow() {
  return new Date().toISOString()
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

function boolValue(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

function numberValue(value, fallback, minimum, maximum) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(maximum, Math.max(minimum, number))
}

function readBooleanSetting(value, fallback) {
  if (value !== null && typeof value === 'object' && typeof value.get === 'function') {
    try {
      return boolValue(value.get(), fallback)
    } catch {
      return fallback
    }
  }
  return boolValue(value, fallback)
}

function resolveSettings(config) {
  const input = config !== null && typeof config === 'object' ? config : {}
  const repository = typeof input.repository === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(input.repository.trim())
    ? input.repository.trim()
    : DEFAULT_CONFIG.repository
  const pluginRepository = typeof input.pluginRepository === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(input.pluginRepository.trim())
    ? input.pluginRepository.trim()
    : DEFAULT_CONFIG.pluginRepository
  return {
    repository,
    pluginRepository,
    checkOnStartup: boolValue(input.checkOnStartup, DEFAULT_CONFIG.checkOnStartup),
    startupDelaySeconds: numberValue(input.startupDelaySeconds, DEFAULT_CONFIG.startupDelaySeconds, 0, 3600),
    checkIntervalMinutes: numberValue(input.checkIntervalMinutes, DEFAULT_CONFIG.checkIntervalMinutes, 1, 40320),
    relaunchAfterInstall: boolValue(input.relaunchAfterInstall, DEFAULT_CONFIG.relaunchAfterInstall),
    get pluginAutoUpdate() {
      return readBooleanSetting(input.pluginAutoUpdate, DEFAULT_CONFIG.pluginAutoUpdate)
    },
    appPath: typeof input.appPath === 'string' ? input.appPath.trim() : '',
  }
}

const DESKTOP_SETTINGS_ENV = 'DSH_DESKTOP_SETTINGS_PATH'

/** Resolve the Desktop shell settings document that stores the native update channel. */
function desktopUpdateSettingsPath() {
  if (typeof process.env[DESKTOP_SETTINGS_ENV] === 'string' && process.env[DESKTOP_SETTINGS_ENV].trim() !== '') {
    return resolve(process.env[DESKTOP_SETTINGS_ENV].trim())
  }
  const appDir = ['@deepseek-ai', 'dsh-desktop']
  if (process.platform === 'win32') {
    const base = typeof process.env.APPDATA === 'string' && process.env.APPDATA !== ''
      ? process.env.APPDATA
      : join(homedir(), 'AppData', 'Roaming')
    return join(base, ...appDir, 'desktop', 'settings.json')
  }
  if (process.platform === 'linux') {
    const base = typeof process.env.XDG_CONFIG_HOME === 'string' && process.env.XDG_CONFIG_HOME !== ''
      ? process.env.XDG_CONFIG_HOME
      : join(homedir(), '.config')
    return join(base, ...appDir, 'desktop', 'settings.json')
  }
  return join(homedir(), 'Library', 'Application Support', ...appDir, 'desktop', 'settings.json')
}

/**
 * Read the effective native Desktop update channel.
 * Mirrors Desktop's validation: missing/invalid channel resolves to stable, and nightly
 * requires a versioned settings document with channelUnlocked=true.
 * @returns {Promise<{channel:'stable'|'develop'|'nightly',includePrerelease:boolean,error:string|null}>}
 */
async function readNativeUpdateChannel() {
  try {
    const raw = await readFile(desktopUpdateSettingsPath(), 'utf8')
    const document = JSON.parse(raw)
    if (document === null || typeof document !== 'object' || Array.isArray(document)) {
      throw new Error('invalid Desktop settings document')
    }
    const updates = document.updates
    if (updates !== undefined && (updates === null || typeof updates !== 'object' || Array.isArray(updates))) {
      throw new Error('invalid Desktop updates settings')
    }
    const selected = updates?.channel
    const channel = selected === 'develop' || selected === 'nightly' || selected === 'stable' ? selected : 'stable'
    const unlocked = document.version === '1' && updates?.channelUnlocked === true
    const effective = channel === 'nightly' && !unlocked ? 'stable' : channel
    return { channel: effective, includePrerelease: effective !== 'stable', error: null }
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ENOENT') {
      return { channel: 'stable', includePrerelease: false, error: null }
    }
    return { channel: 'stable', includePrerelease: false, error: errorText(error) }
  }
}

let githubTokenCache = null
let githubTokenResolvedAt = 0
async function resolveGithubToken() {
  if (githubTokenCache !== null) return githubTokenCache
  if (Date.now() - githubTokenResolvedAt < 60_000) return null
  githubTokenResolvedAt = Date.now()
  for (const name of ['GITHUB_TOKEN', 'GH_TOKEN']) {
    const value = process.env[name]
    if (typeof value === 'string' && value.trim() !== '') {
      githubTokenCache = value.trim()
      return githubTokenCache
    }
  }
  for (const executable of ['gh', '/opt/homebrew/bin/gh', '/usr/local/bin/gh']) {
    try {
      const { stdout } = await execFileAsync(executable, ['auth', 'token'], { timeout: 5000 })
      const token = stdout.trim()
      if (token !== '' && !/invalid|expired/i.test(token)) {
        githubTokenCache = token
        return githubTokenCache
      }
    } catch {
      // Try the next gh location; anonymous calls still work.
    }
  }
  githubTokenCache = null
  return null
}

function githubApiHeaders(token) {
  return token === null || token === undefined || token === ''
    ? {}
    : { Authorization: `Bearer ${token}` }
}

function rateLimitTimeFrom(response, bodyText) {
  if (!((response.status === 403 || response.status === 429) && /rate limit/i.test(bodyText))) return null
  const reset = Number(response.headers.get('x-ratelimit-reset') ?? '')
  const retryAfter = Number(response.headers.get('retry-after') ?? '')
  if (Number.isFinite(reset) && reset > 0) return new Date(reset * 1000).toISOString()
  if (Number.isFinite(retryAfter) && retryAfter > 0) return new Date(Date.now() + retryAfter * 1000).toISOString()
  return 'later'
}

function detectAppPath() {
  const executable = process.execPath
  if (typeof executable !== 'string' || executable === '') return undefined
  const bundle = dirname(dirname(dirname(executable)))
  return basename(bundle) === 'DeepSeek Harness.app' ? bundle : undefined
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error !== null && typeof error === 'object' && error.code === 'EPERM'
  }
}

function isHelperAlive(pid) {
  if (!isPidAlive(pid)) return false
  try {
    const output = execFileSync('/bin/ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8', timeout: 5000 })
    return output.includes('apply-update.sh')
  } catch {
    return false
  }
}

async function readBundleVersion(appPath) {
  const { stdout } = await execFileAsync('/usr/libexec/PlistBuddy',
    ['-c', 'Print :CFBundleShortVersionString', join(appPath, 'Contents', 'Info.plist')], { timeout: 10000 })
  return stdout.trim()
}

async function readBundleIdentifier(appPath) {
  const { stdout } = await execFileAsync('/usr/libexec/PlistBuddy',
    ['-c', 'Print :CFBundleIdentifier', join(appPath, 'Contents', 'Info.plist')], { timeout: 10000 })
  return stdout.trim()
}

async function fileExists(path) {
  if (typeof path !== 'string' || path === '') return false
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

function emptyState() {
  return {
    schemaVersion: 1,
    lastCheckAt: null,
    lastCheckResult: null,
    lastCheckError: null,
    latestVersion: null,
    latestTag: null,
    latestCommit: null,
    latestPublishedAt: null,
    latestDmgName: null,
    stagedVersion: null,
    stagedDmgPath: null,
    stagedSha256: null,
    stagedTag: null,
    stagedCommit: null,
    stagedAt: null,
    installedVersionAtStage: null,
    helperPid: null,
    preparePid: null,
    appliedVersion: null,
    appliedAt: null,
    lastApplyResult: null,
    cancelledVersion: null,
    pendingRestartVersion: null,
    pendingRestartAt: null,
    pluginLastCheckAt: null,
    pluginLastCheckResult: null,
    pluginLastCheckError: null,
    pluginLatestVersion: null,
    pluginLatestTag: null,
    pluginLatestPublishedAt: null,
    pluginUpdatedAt: null,
    pluginUpdatedFrom: null,
    pluginUpdatedTo: null,
    pluginBackupPath: null,
    pluginLastUpdateResult: null,
  }
}

function textOutput() {
  return {
    schema: { type: 'string' },
    render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
  }
}

function noArguments() {
  return { type: 'object', properties: {}, additionalProperties: false }
}

class IntelUpdater {
  constructor(ctx, settings) {
    this.ctx = ctx
    this.settings = settings
    const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== ''
      ? process.env.DSH_HOME.trim()
      : join(homedir(), '.dsh')
    this.cacheDir = join(home, 'plugin-data', 'dsh-intel-updater')
    this.statePath = join(this.cacheDir, 'state.json')
    this.downloadsDir = join(this.cacheDir, 'downloads')
    this.backupsDir = join(this.cacheDir, 'backups')
    this.logPath = join(this.cacheDir, 'update.log')
    this.lastApplyPath = join(this.cacheDir, 'last-apply.log')
    this.prepareProgressPath = join(this.cacheDir, 'prepare-progress.json')
    this.releasesCachePath = join(this.cacheDir, 'releases-cache.json')
    this.pluginReleasesCachePath = join(this.cacheDir, 'plugin-releases-cache.json')
    this.pluginDownloadsDir = join(this.cacheDir, 'plugin-downloads')
    this.pluginBackupsDir = join(this.cacheDir, 'plugin-backups')
    this.helperPath = join(PLUGIN_DIR, 'apply-update.sh')
    this.appPath = settings.appPath !== '' ? resolve(settings.appPath) : detectAppPath()
    this.runningCheck = null
    this.runningPluginCheck = null
    this.pluginUpdating = false
    this.rateLimitUntil = 0
    this.stateWriteChain = Promise.resolve()
    this.disabled = false
    this.supported = process.platform === 'darwin' && process.arch === 'x64'
  }

  async ensureDirs() {
    await mkdir(this.cacheDir, { recursive: true, mode: 0o700 })
    await mkdir(this.downloadsDir, { recursive: true, mode: 0o700 })
    await mkdir(this.backupsDir, { recursive: true, mode: 0o700 })
    await mkdir(this.pluginDownloadsDir, { recursive: true, mode: 0o700 })
    await mkdir(this.pluginBackupsDir, { recursive: true, mode: 0o700 })
  }

  async log(message) {
    try {
      await appendFile(this.logPath, `${isoNow()} ${message}\n`, { mode: 0o600 })
    } catch {
      // Logging is diagnostic only.
    }
  }

  async readState() {
    let result = emptyState()
    try {
      const parsed = JSON.parse(await readFile(this.statePath, 'utf8'))
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        result = { ...emptyState(), ...parsed }
      }
    } catch {
      // Missing or unreadable state starts clean.
    }
    Object.defineProperty(result, STATE_BASELINE, {
      value: { ...result },
      enumerable: false,
      configurable: true,
    })
    return result
  }

  async writeState(state, force = false) {
    const run = async () => {
      if (this.disabled && !force) return
      await this.ensureDirs()
      // Merge only the fields this flow changed into the latest on-disk state so
      // concurrent DSH checks and plugin self-checks never overwrite each other.
      const baseline = state !== null && typeof state === 'object' && Object.prototype.hasOwnProperty.call(state, STATE_BASELINE)
        ? state[STATE_BASELINE]
        : null
      const current = await this.readState()
      const merged = { ...current }
      if (baseline !== null && typeof baseline === 'object') {
        for (const key of Object.keys(state)) {
          if (!Object.prototype.hasOwnProperty.call(baseline, key) || state[key] !== baseline[key]) {
            merged[key] = state[key]
          }
        }
      } else {
        for (const key of Object.keys(state)) merged[key] = state[key]
      }
      const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      const temporary = `${this.statePath}.tmp-${suffix}`
      await writeFile(temporary, `${JSON.stringify(merged, null, 2)}\n`, { mode: 0o600 })
      let lastError
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await rename(temporary, this.statePath)
          if (baseline !== null) {
            Object.assign(state, merged)
            Object.defineProperty(state, STATE_BASELINE, {
              value: { ...merged },
              enumerable: false,
              configurable: true,
            })
          }
          return
        } catch (error) {
          lastError = error
          const code = error !== null && typeof error === 'object' ? error.code : undefined
          if (code !== 'ENOENT' && code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') break
          await new Promise((resolveDelay) => setTimeout(resolveDelay, 50 * (attempt + 1)))
        }
      }
      await rm(temporary, { force: true }).catch(() => {})
      throw lastError
    }
    const chained = this.stateWriteChain.catch(() => {}).then(run)
    this.stateWriteChain = chained.catch(() => {})
    return chained
  }

  async readLastApply() {
    try {
      const text = (await readFile(this.lastApplyPath, 'utf8')).trim()
      return text === '' ? null : text.split('\n').at(-1)
    } catch {
      return null
    }
  }

  async readPrepareProgress() {
    try {
      const parsed = JSON.parse(await readFile(this.prepareProgressPath, 'utf8'))
      if (parsed === null || typeof parsed !== 'object') return null
      const percent = Number(parsed.percent)
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) return null
      return {
        percent: Math.round(percent),
        stage: typeof parsed.stage === 'string' && parsed.stage !== '' ? parsed.stage : null,
      }
    } catch {
      return null
    }
  }

  requireAppPath() {
    if (!this.supported) throw new Error('The Intel updater only supports macOS x64 (Intel) DSH Desktop builds')
    if (this.appPath === undefined || this.appPath === '') {
      throw new Error('Cannot locate DeepSeek Harness.app from the running executable; set appPath in the plugin config')
    }
    return this.appPath
  }

  async getCurrentVersion() {
    const profileContext = this.ctx.get('profileContext')
    if (profileContext !== null && profileContext !== undefined && typeof profileContext.runtimeVersion === 'string' && profileContext.runtimeVersion.trim() !== '') {
      return profileContext.runtimeVersion.trim()
    }
    return readBundleVersion(this.requireAppPath())
  }

  async getDiskVersion() {
    if (this.appPath === undefined) return undefined
    try {
      return await readBundleVersion(this.appPath)
    } catch {
      return undefined
    }
  }

  async downloadToFile(url, destination) {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) throw new Error('Refusing to download from a non-HTTPS URL')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new Error('Download timed out')), 30 * 60 * 1000)
    const temporary = `${destination}.part`
    try {
      const response = await fetch(url, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/octet-stream', 'Accept-Encoding': 'identity' },
      })
      if (!response.ok || response.body === null) {
        throw new Error(`Download failed with HTTP ${response.status} ${response.statusText}`)
      }
      const declaredLength = Number(response.headers.get('content-length') ?? '0')
      if (declaredLength > 4 * 1024 * 1024 * 1024) throw new Error('Refusing an unexpectedly large download')
      await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary, { mode: 0o600 }))
      return temporary
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => {})
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  async fetchText(url, timeoutMs = 30_000) {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) throw new Error('Refusing a non-HTTPS request')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs)
    try {
      const token = /^https:\/\/api\.github\.com\//i.test(url) ? await resolveGithubToken() : null
      const response = await fetch(url, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json, */*', 'Accept-Encoding': 'identity', ...githubApiHeaders(token) },
      })
      const text = await response.text()
      if (!response.ok) throw new Error(`Request failed with HTTP ${response.status}: ${text.slice(0, 240)}`)
      return text
    } finally {
      clearTimeout(timer)
    }
  }

  async fetchJson(url, timeoutMs = 30_000) {
    const text = await this.fetchText(url, timeoutMs)
    try {
      return JSON.parse(text)
    } catch {
      throw new Error('GitHub returned invalid JSON')
    }
  }

  async sha256File(path) {
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    return hash.digest('hex')
  }

  async readPluginVersion() {
    try {
      const manifest = JSON.parse(await readFile(join(PLUGIN_DIR, 'package.json'), 'utf8'))
      return typeof manifest?.version === 'string' && manifest.version.trim() !== '' ? manifest.version.trim() : null
    } catch {
      return null
    }
  }

  async fetchPluginReleases() {
    const url = `https://api.github.com/repos/${this.settings.pluginRepository}/releases?per_page=20`
    let cached
    try {
      const parsed = JSON.parse(await readFile(this.pluginReleasesCachePath, 'utf8'))
      if (parsed !== null && typeof parsed === 'object' && typeof parsed.etag === 'string' && Array.isArray(parsed.releases)) {
        cached = parsed
      }
    } catch {
      // A missing or unreadable cache falls back to a full request.
    }
    if (Date.now() < this.rateLimitUntil) {
      if (cached !== undefined) return cached.releases
      throw new Error(`GitHub API rate limit reached; next request should work after ${new Date(this.rateLimitUntil).toISOString()}`)
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new Error('Request timed out')), 30_000)
    try {
      const token = await resolveGithubToken()
      const headers = {
        'User-Agent': USER_AGENT,
        Accept: 'application/vnd.github+json, */*',
        'Accept-Encoding': 'identity',
        ...githubApiHeaders(token),
        ...(cached === undefined ? {} : { 'If-None-Match': cached.etag }),
      }
      let response = await fetch(url, { redirect: 'follow', signal: controller.signal, headers })
      if (response.status === 401 && token !== null && token !== undefined) {
        const anonymousHeaders = { ...headers }
        delete anonymousHeaders.Authorization
        response = await fetch(url, { redirect: 'follow', signal: controller.signal, headers: anonymousHeaders })
      }
      if (response.status === 304 && cached !== undefined) return cached.releases
      const text = await response.text()
      if (!response.ok) {
        const when = rateLimitTimeFrom(response, text)
        if (when !== null) {
          const until = when === 'later' ? Date.now() + 60_000 : Date.parse(when)
          if (Number.isFinite(until)) this.rateLimitUntil = Math.max(this.rateLimitUntil, until)
          if (cached !== undefined) return cached.releases
          throw new Error(`GitHub API rate limit reached; next request should work after ${when}`)
        }
        throw new Error(`Request failed with HTTP ${response.status}: ${text.slice(0, 240)}`)
      }
      let releases
      try {
        releases = JSON.parse(text)
      } catch {
        throw new Error('GitHub returned invalid JSON')
      }
      if (!Array.isArray(releases)) throw new Error('GitHub release response is not a list')
      const etag = response.headers.get('etag')
      if (typeof etag === 'string' && etag !== '') {
        await writeFile(this.pluginReleasesCachePath, `${JSON.stringify({ etag, releases })}\n`, { mode: 0o600 }).catch(() => {})
      }
      return releases
    } finally {
      clearTimeout(timer)
    }
  }

  /** Copy plugin files into a destination, excluding git metadata and the data dir. */
  async copyPluginFiles(destination) {
    await cp(PLUGIN_DIR, destination, {
      recursive: true,
      force: true,
      filter: (source) => {
        const relative = source.slice(PLUGIN_DIR.length).replace(/^[/\\]+/, '')
        if (relative === '') return true
        const top = relative.split(/[/\\]/)[0]
        return top !== '.git' && top !== 'node_modules' && top !== '.DS_Store'
      },
    })
  }

  async extractPluginTarball(tarballPath, destination) {
    const extractDir = await mkdtemp(join(this.cacheDir, 'plugin-extract-'))
    try {
      await execFileAsync('/usr/bin/tar', ['-xzf', tarballPath, '-C', extractDir], { timeout: 120_000 })
      const entries = (await readdir(extractDir, { withFileTypes: true })).filter((entry) => entry.isDirectory())
      if (entries.length !== 1) throw new Error('Plugin release archive does not contain a single root directory')
      const root = join(extractDir, entries[0].name)
      await rm(destination, { recursive: true, force: true }).catch(() => {})
      await cp(root, destination, { recursive: true, force: true })
      return true
    } finally {
      await rm(extractDir, { recursive: true, force: true }).catch(() => {})
    }
  }

  async validateExtractedPlugin(dir, expectedVersion) {
    const manifestPath = join(dir, 'package.json')
    let manifest
    try {
      manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    } catch {
      throw new Error('Downloaded plugin has no readable package.json')
    }
    if (manifest?.name !== PLUGIN_PACKAGE_NAME) {
      throw new Error(`Downloaded plugin package name is ${String(manifest?.name)}, expected ${PLUGIN_PACKAGE_NAME}`)
    }
    if (manifest?.version !== expectedVersion) {
      throw new Error(`Downloaded plugin version is ${String(manifest?.version)}, expected ${expectedVersion}`)
    }
    for (const relative of PLUGIN_REQUIRED_FILES) {
      if (!(await fileExists(join(dir, relative)))) {
        throw new Error(`Downloaded plugin is missing required file ${relative}`)
      }
    }
    await stat(join(dir, 'apply-update.sh'))
    const range = manifest?.engines?.dsh
    if (typeof range !== 'string' || range.trim() === '') {
      throw new Error('Downloaded plugin declares no engines.dsh compatibility range')
    }
    let runtimeVersion = null
    try {
      runtimeVersion = await this.getCurrentVersion()
    } catch {
      runtimeVersion = null
    }
    if (runtimeVersion !== null && !satisfiesRange(runtimeVersion, range)) {
      throw new Error(`Downloaded plugin requires DSH ${range}, but this runtime is ${runtimeVersion}; refusing an incompatible self-update`)
    }
    return manifest
  }

  /** Restore the plugin files from a self-update backup, preserving .git and node_modules. */
  async restorePluginBackup(backupDir) {
    const preserve = new Set(['.git', 'node_modules', '.DS_Store', '.plugin-update-target'])
    const current = await readdir(PLUGIN_DIR, { withFileTypes: true })
    for (const entry of current) {
      if (preserve.has(entry.name)) continue
      await rm(join(PLUGIN_DIR, entry.name), { recursive: true, force: true })
    }
    const backupEntries = await readdir(backupDir, { withFileTypes: true })
    for (const entry of backupEntries) {
      if (preserve.has(entry.name)) continue
      await cp(join(backupDir, entry.name), join(PLUGIN_DIR, entry.name), { recursive: true, force: true })
    }
    await chmod(join(PLUGIN_DIR, 'apply-update.sh'), 0o755).catch(() => {})
    return true
  }

  /** Install an already extracted and validated plugin copy over PLUGIN_DIR, preserving .git. */
  async replacePluginFiles(stagedDir, previousVersion, newVersion) {
    const backupDir = join(this.pluginBackupsDir, `previous-${Date.now()}`)
    await this.copyPluginFiles(backupDir)
    const targetRoot = join(PLUGIN_DIR, '.plugin-update-target')
    try {
      await rm(targetRoot, { recursive: true, force: true })
      await cp(stagedDir, targetRoot, { recursive: true, force: true })
      if (!(await fileExists(join(targetRoot, 'package.json')))) throw new Error('Staged plugin copy is incomplete')
      const preserve = new Set(['.git', 'node_modules', '.DS_Store', '.plugin-update-target'])
      const currentEntries = await readdir(PLUGIN_DIR, { withFileTypes: true })
      for (const entry of currentEntries) {
        if (preserve.has(entry.name)) continue
        await rm(join(PLUGIN_DIR, entry.name), { recursive: true, force: true })
      }
      const stagedEntries = await readdir(targetRoot, { withFileTypes: true })
      for (const entry of stagedEntries) {
        if (preserve.has(entry.name)) continue
        await rename(join(targetRoot, entry.name), join(PLUGIN_DIR, entry.name))
      }
      await rm(targetRoot, { recursive: true, force: true }).catch(() => {})
      await chmod(join(PLUGIN_DIR, 'apply-update.sh'), 0o755).catch(() => {})
      return backupDir
    } catch (error) {
      await rm(targetRoot, { recursive: true, force: true }).catch(() => {})
      try {
        const preserve = new Set(['.git', 'node_modules', '.DS_Store', '.plugin-update-target'])
        const backupEntries = await readdir(backupDir, { withFileTypes: true })
        for (const entry of backupEntries) {
          if (preserve.has(entry.name)) continue
          await rm(join(PLUGIN_DIR, entry.name), { recursive: true, force: true }).catch(() => {})
        }
        for (const entry of backupEntries) {
          if (preserve.has(entry.name)) continue
          await cp(join(backupDir, entry.name), join(PLUGIN_DIR, entry.name), { recursive: true, force: true })
        }
      } catch {
        // Best effort rollback; the backup path is reported in state.
      }
      throw error
    }
  }

  async reloadSelf() {
    const manager = this.ctx.get('pluginManager')
    if (manager === null || manager === undefined || typeof manager.listPlugins !== 'function' || typeof manager.setPluginEnabled !== 'function') {
      throw new Error('The DSH plugin manager is unavailable; restart DSH to load the updated plugin')
    }
    const entryId = 'include:dsh-intel-updater'
    const before = await manager.listPlugins()
    const row = Array.isArray(before) ? before.find((item) => item?.entryId === entryId) : undefined
    if (row === undefined) {
      throw new Error('The updater plugin row was not found in the current profile; restart DSH to load the updated plugin')
    }
    if (typeof row.readOnlyReason === 'string' && row.readOnlyReason !== '') {
      throw new Error(`The updater plugin row cannot be reloaded (${row.readOnlyReason}); restart DSH to load the updated plugin`)
    }
    const result = await manager.setPluginEnabled(entryId, true)
    if (result !== null && typeof result === 'object' && result.application !== 'applied') {
      const detail = result.error?.message ?? result.restartReason ?? 'reload did not apply'
      throw new Error(`The updater plugin files were installed, but reloading needs a DSH restart: ${detail}`)
    }
    // Confirm the row is enabled and did not land in a failed fiber after reload.
    const after = await manager.listPlugins().catch(() => null)
    if (Array.isArray(after)) {
      const current = after.find((item) => item?.entryId === entryId)
      if (current !== undefined) {
        if (current.enabled === false) throw new Error('The updater plugin row was disabled during reload')
        if (typeof current.fiberPhase === 'string' && (current.fiberPhase === 'failed' || current.fiberPhase === 'error')) {
          throw new Error(`The updater plugin failed to activate after reload (phase ${current.fiberPhase})`)
        }
      }
    }
    return true
  }

  scheduleSelfReload(previousVersion, newVersion, backupDir) {
    const delay = Number.isFinite(this.selfReloadDelayMs) ? Math.max(0, this.selfReloadDelayMs) : 250
    const timer = setTimeout(() => {
      void this.reloadSelf().then(async () => {
        await this.log(`plugin ${newVersion} reload requested after installing from ${previousVersion}`)
        const state = await this.readState().catch(() => null)
        if (state !== null) {
          state.pluginLastUpdateResult = `installed ${newVersion}; reloaded`
          await this.writeState(state, true).catch(() => {})
        }
      }).catch(async (error) => {
        await this.log(`plugin ${newVersion} reload failed: ${errorText(error)}; attempting rollback to ${previousVersion}`)
        let rollback = null
        if (typeof backupDir === 'string' && backupDir !== '') {
          try {
            await this.restorePluginBackup(backupDir)
            await this.reloadSelf()
            rollback = true
            await this.log(`rolled back plugin files to ${previousVersion} after reload failure`)
          } catch (rollbackError) {
            rollback = false
            await this.log(`plugin rollback failed: ${errorText(rollbackError)}`)
          }
        }
        const state = await this.readState().catch(() => null)
        if (state !== null) {
          state.pluginLastUpdateResult = rollback === true
            ? `install of ${newVersion} failed to reload; rolled back to ${previousVersion}`
            : `installed ${newVersion}; reload required: ${errorText(error)}`
          await this.writeState(state, true).catch(() => {})
        }
      })
    }, delay)
    if (typeof timer.unref === 'function') timer.unref()
  }

  async detectPluginUpdate() {
    const state = await this.readState()
    const currentVersion = await this.readPluginVersion()
    if (currentVersion === null) throw new Error('Cannot read the installed plugin version from package.json')
    state.pluginLastCheckAt = isoNow()
    state.pluginLastCheckResult = 'checking'
    state.pluginLastCheckError = null
    await this.writeState(state)
    try {
      const releases = await this.fetchPluginReleases()
      const candidate = latestPluginRelease(releases)
      if (candidate === null) {
        state.pluginLastCheckResult = 'no-release'
        state.pluginLastCheckError = null
        await this.writeState(state)
        return { state, candidate: null, currentVersion }
      }
      state.pluginLatestVersion = candidate.version
      state.pluginLatestTag = candidate.tag
      state.pluginLatestPublishedAt = typeof candidate.release.published_at === 'string' ? candidate.release.published_at : null
      if (isNewerVersion(candidate.version, currentVersion)) {
        state.pluginLastCheckResult = 'update-available'
        await this.writeState(state)
        if (this.settings.pluginAutoUpdate === true && !this.disabled) {
          try {
            const installMessage = await this.installPluginUpdate(candidate)
            return { state: await this.readState(), candidate, currentVersion, installMessage }
          } catch (error) {
            const latestState = await this.readState().catch(() => state)
            latestState.pluginLastUpdateResult = `automatic update failed: ${errorText(error)}`
            await this.writeState(latestState).catch(() => {})
            return { state: latestState, candidate, currentVersion, installMessage: `automatic update failed: ${errorText(error)}` }
          }
        }
        return { state, candidate, currentVersion }
      }
      state.pluginLastCheckResult = 'up-to-date'
      await this.writeState(state)
      return { state, candidate, currentVersion }
    } catch (error) {
      state.pluginLastCheckResult = 'error'
      state.pluginLastCheckError = errorText(error)
      if (this.rateLimitUntil > Date.now()) this.scheduleRateLimitRetry()
      await this.writeState(state).catch(() => {})
      throw error
    }
  }

  /** Check for a newer release of this plugin itself. */
  async checkPluginUpdate() {
    if (this.runningPluginCheck !== null) return this.runningPluginCheck
    const running = this.runCheckPluginUpdate().finally(() => { this.runningPluginCheck = null })
    this.runningPluginCheck = running
    return running
  }

  async runCheckPluginUpdate() {
    await this.ensureDirs()
    const { candidate, currentVersion, installMessage } = await this.detectPluginUpdate()
    if (candidate === null) {
      return `No published release was found in ${this.settings.pluginRepository}. Current plugin version: ${currentVersion}.`
    }
    if (!isNewerVersion(candidate.version, currentVersion)) {
      return `Plugin is up to date: ${currentVersion}. Latest release: ${candidate.version}.`
    }
    if (typeof installMessage === 'string') return `Plugin ${candidate.version} is available; automatic update started. ${installMessage}`
    return `Plugin ${candidate.version} is available (current: ${currentVersion}). Use "Update plugin" to install it.`
  }

  /** Run the automatic plugin self-update path when enabled, used by startup and interval timers. */
  async runPluginAutoUpdateCheck() {
    if (this.disabled || this.settings.pluginAutoUpdate !== true) return false
    if (this.pluginUpdating) return false
    if (this.runningPluginCheck !== null) return false
    if (Date.now() < this.rateLimitUntil) {
      await this.log(`automatic plugin update check deferred: GitHub API rate limit cools down until ${new Date(this.rateLimitUntil).toISOString()}`)
      return false
    }
    try {
      const message = await this.checkPluginUpdate()
      await this.log(`automatic plugin update check finished: ${message}`)
      return true
    } catch (error) {
      await this.log(`automatic plugin update check failed: ${errorText(error)}`)
      return false
    }
  }

  async setPluginAutoUpdateSetting(value, editor, entry) {
    if (editor === undefined || editor === null) throw new Error('Configuration cannot be saved in this profile')
    if (entry === undefined || entry === null) throw new Error('Configuration entry is unavailable')
    if (this.settings.pluginAutoUpdate === value) {
      return `Plugin automatic update is already ${value ? 'enabled' : 'disabled'}.`
    }
    await editor.edit(entry, (current) => ({ ...current, pluginAutoUpdate: value }))
    await this.log(`plugin automatic update ${value ? 'enabled' : 'disabled'}`)
    if ((this.settings.pluginAutoUpdate === true) !== value) {
      await this.log(`pluginAutoUpdate was saved as ${value}, but the live value is ${this.settings.pluginAutoUpdate}; configuration may need a reload`)
    }
    if (value) {
      void this.runPluginAutoUpdateCheck().catch((error) => { void this.log(`automatic plugin update after enabling failed: ${errorText(error)}`) })
    }
    return value
  }

  async installPluginUpdate(prefetchedCandidate = null) {
    if (this.pluginUpdating) throw new Error('A plugin update is already in progress')
    this.pluginUpdating = true
    const state = await this.readState()
    try {
      await this.ensureDirs()
      const currentVersion = await this.readPluginVersion()
      if (currentVersion === null) throw new Error('Cannot read the installed plugin version from package.json')
      let candidate = prefetchedCandidate
      if (candidate === null || candidate === undefined) {
        const releases = await this.fetchPluginReleases()
        candidate = latestPluginRelease(releases)
        if (candidate !== null) {
          state.pluginLatestVersion = candidate.version
          state.pluginLatestTag = candidate.tag
          state.pluginLatestPublishedAt = typeof candidate.release.published_at === 'string' ? candidate.release.published_at : null
          state.pluginLastCheckAt = isoNow()
          state.pluginLastCheckResult = isNewerVersion(candidate.version, currentVersion) ? 'update-available' : 'up-to-date'
          state.pluginLastCheckError = null
          await this.writeState(state)
        }
      }
      if (candidate === null) {
        state.pluginLastUpdateResult = 'no published release found'
        await this.writeState(state)
        return `No published release was found in ${this.settings.pluginRepository}. Current plugin version: ${currentVersion}.`
      }
      if (!isNewerVersion(candidate.version, currentVersion)) {
        state.pluginLastCheckResult = 'up-to-date'
        state.pluginLastUpdateResult = `already up to date at ${currentVersion}`
        await this.writeState(state)
        return `Plugin is already up to date: ${currentVersion}.`
      }
      const destination = join(this.pluginDownloadsDir, `plugin-${candidate.tag}.tar.gz`)
      const temporary = await this.downloadToFile(candidate.tarballUrl, destination)
      await rm(destination, { force: true }).catch(() => {})
      await rename(temporary, destination)
      const stagedDir = join(this.cacheDir, 'plugin-staged')
      await rm(stagedDir, { recursive: true, force: true }).catch(() => {})
      await mkdir(stagedDir, { recursive: true, mode: 0o700 })
      try {
        await this.extractPluginTarball(destination, stagedDir)
        await this.validateExtractedPlugin(stagedDir, candidate.version)
        const backupDir = await this.replacePluginFiles(stagedDir, currentVersion, candidate.version)
        state.pluginUpdatedAt = isoNow()
        state.pluginUpdatedFrom = currentVersion
        state.pluginUpdatedTo = candidate.version
        state.pluginBackupPath = backupDir
        state.pluginLastUpdateResult = `installed ${candidate.version}; reloading`
        state.pluginLastCheckResult = 'up-to-date'
        state.pluginLastCheckError = null
        await this.writeState(state, true)
        await this.log(`plugin updated ${currentVersion} -> ${candidate.version}; backup at ${backupDir}`)
        this.scheduleSelfReload(currentVersion, candidate.version, backupDir)
        return `Plugin files updated from ${currentVersion} to ${candidate.version}. Reloading the plugin now.`
      } finally {
        await rm(stagedDir, { recursive: true, force: true }).catch(() => {})
        await rm(destination, { force: true }).catch(() => {})
      }
    } catch (error) {
      state.pluginLastUpdateResult = `failed: ${errorText(error)}`
      await this.writeState(state, true).catch(() => {})
      await this.log(`plugin update failed: ${errorText(error)}`)
      throw error
    } finally {
      this.pluginUpdating = false
    }
  }

  async fetchReleases() {
    const url = `https://api.github.com/repos/${this.settings.repository}/releases?per_page=20`
    let cached
    try {
      const parsed = JSON.parse(await readFile(this.releasesCachePath, 'utf8'))
      if (parsed !== null && typeof parsed === 'object' && typeof parsed.etag === 'string' && Array.isArray(parsed.releases)) {
        cached = parsed
      }
    } catch {
      // A missing or unreadable cache falls back to a full request.
    }
    if (Date.now() < this.rateLimitUntil) {
      if (cached !== undefined) return cached.releases
      throw new Error(`GitHub API rate limit reached; next request should work after ${new Date(this.rateLimitUntil).toISOString()}`)
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new Error('Request timed out')), 30_000)
    try {
      const token = await resolveGithubToken()
      const headers = {
        'User-Agent': USER_AGENT,
        Accept: 'application/vnd.github+json, */*',
        'Accept-Encoding': 'identity',
        ...githubApiHeaders(token),
        ...(cached === undefined ? {} : { 'If-None-Match': cached.etag }),
      }
      let response = await fetch(url, { redirect: 'follow', signal: controller.signal, headers })
      if (response.status === 401 && token !== null && token !== undefined) {
        const anonymousHeaders = { ...headers }
        delete anonymousHeaders.Authorization
        response = await fetch(url, { redirect: 'follow', signal: controller.signal, headers: anonymousHeaders })
      }
      if (response.status === 304 && cached !== undefined) return cached.releases
      const text = await response.text()
      if (!response.ok) {
        const when = rateLimitTimeFrom(response, text)
        if (when !== null) {
          const until = when === 'later' ? Date.now() + 60_000 : Date.parse(when)
          if (Number.isFinite(until)) this.rateLimitUntil = Math.max(this.rateLimitUntil, until)
          if (cached !== undefined) return cached.releases
          throw new Error(`GitHub API rate limit reached; next request should work after ${when}`)
        }
        throw new Error(`Request failed with HTTP ${response.status}: ${text.slice(0, 240)}`)
      }
      let releases
      try {
        releases = JSON.parse(text)
      } catch {
        throw new Error('GitHub returned invalid JSON')
      }
      if (!Array.isArray(releases)) throw new Error('GitHub release response is not a list')
      const etag = response.headers.get('etag')
      if (typeof etag === 'string' && etag !== '') {
        await writeFile(this.releasesCachePath, `${JSON.stringify({ etag, releases })}\n`, { mode: 0o600 }).catch(() => {})
      }
      return releases
    } finally {
      clearTimeout(timer)
    }
  }

  isVersionAllowed(version, includePrerelease) {
    return includePrerelease || !isPrereleaseVersion(version)
  }

  candidateAllowed(candidate, includePrerelease) {
    return includePrerelease
      || (!isPrereleaseVersion(candidate.version) && candidate.release.prerelease !== true)
  }

  async getReleasePolicy() {
    return readNativeUpdateChannel()
  }

  async findCandidate(policy) {
    const releases = await this.fetchReleases()
    if (!Array.isArray(releases)) throw new Error('GitHub release response is not a list')
    const sorted = releases
      .map((release) => candidateFromRelease(release))
      .filter((candidate) => candidate !== null)
      .sort((left, right) => {
        const versionOrder = compareVersions(right.version, left.version)
        if (versionOrder !== 0) return versionOrder
        return (Date.parse(right.release.published_at ?? '') || 0) - (Date.parse(left.release.published_at ?? '') || 0)
      })
    const includePrerelease = policy?.includePrerelease === true
    const candidates = sorted.filter((candidate) => this.candidateAllowed(candidate, includePrerelease))
    const skipped = !includePrerelease && candidates.length === 0
      ? (sorted.find((candidate) => !this.candidateAllowed(candidate, includePrerelease)) ?? null)
      : null
    for (const candidate of candidates) {
      try {
        const sourceText = await this.fetchText(candidate.source.browser_download_url)
        const source = sourceForIntelDmg(JSON.parse(sourceText), candidate.version)
        if (source === null) {
          await this.log(`skipping release ${candidate.tag}: source.json does not describe an Intel macOS build for ${candidate.version}`)
          continue
        }
        return { found: { candidate, source, sourceText }, skipped }
      } catch (error) {
        await this.log(`skipping release ${candidate.tag}: ${errorText(error)}`)
      }
    }
    return { found: null, skipped }
  }

  async verifyDmgContents(dmgPath, expectedVersion) {
    const mount = await mkdtemp(join(this.cacheDir, 'verify-'))
    let mounted = false
    try {
      await execFileAsync('/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mount, dmgPath], { timeout: 300_000 })
      mounted = true
      const app = join(mount, 'DeepSeek Harness.app')
      await stat(app)
      const version = await readBundleVersion(app)
      if (version !== expectedVersion) throw new Error(`DMG app version is ${version}, expected ${expectedVersion}`)
      const identifier = await readBundleIdentifier(app)
      if (identifier !== 'com.deepseek.harness') throw new Error(`DMG app identifier is ${identifier}, expected com.deepseek.harness`)
      const { stdout } = await execFileAsync('/usr/bin/file', ['-b', join(app, 'Contents', 'MacOS', 'DeepSeek Harness')], { timeout: 30_000 })
      if (!stdout.includes('x86_64')) throw new Error('DMG app executable is not Intel x86_64')
    } finally {
      if (mounted) await execFileAsync('/usr/bin/hdiutil', ['detach', mount], { timeout: 120_000 }).catch(() => {})
      await rm(mount, { recursive: true, force: true }).catch(() => {})
    }
  }

  async cleanDownloads(keep) {
    try {
      for (const entry of await readdir(this.downloadsDir)) {
        const path = join(this.downloadsDir, entry)
        if (path === keep) continue
        if (entry.endsWith('.dmg') || entry.endsWith('.part')) await rm(path, { force: true }).catch(() => {})
      }
    } catch {
      // Best effort.
    }
  }

  preparedAppPath(version) {
    if (this.appPath === undefined || typeof version !== 'string' || version === '') return null
    return join(dirname(this.appPath), `.DSH-Update-${version}.app`)
  }

  prepareTempAppPath(version, pid) {
    if (this.appPath === undefined || typeof version !== 'string' || version === '') return null
    return join(dirname(this.appPath), `.DSH-Update-${version}-p${pid}.app`)
  }

  async isPreparedApp(version) {
    const app = this.preparedAppPath(version)
    if (app === null) return false
    try {
      const info = await stat(app)
      if (!info.isDirectory()) return false
      if ((await readBundleVersion(app)) !== version) return false
      return (await readBundleIdentifier(app)) === 'com.deepseek.harness'
    } catch {
      return false
    }
  }

  async stopHelper(state) {
    const pid = Number(state.helperPid)
    if (isHelperAlive(pid)) {
      try {
        process.kill(pid, 'SIGTERM')
      } catch {
        // The helper may have just exited.
      }
      for (let attempt = 0; attempt < 20 && isPidAlive(pid); attempt += 1) {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 100))
      }
      if (isHelperAlive(pid)) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {
          // Already gone.
        }
      }
      await this.log(`stopped previous update helper pid=${pid}`)
    }
    if (Number.isInteger(pid) && pid > 0 && state.stagedVersion !== null && this.appPath !== undefined) {
      const stage = join(dirname(this.appPath), `.DSH-Update-${state.stagedVersion}-p${pid}.app`)
      await rm(stage, { recursive: true, force: true }).catch(() => {})
    }
    if (state.stagedVersion !== null && this.appPath !== undefined) {
      const prepared = this.preparedAppPath(state.stagedVersion)
      if (prepared !== null) await rm(prepared, { recursive: true, force: true }).catch(() => {})
    }
    state.helperPid = null
  }

  async stopPreparation(state, removePrepared = true) {
    const pid = Number(state.preparePid)
    await rm(this.prepareProgressPath, { force: true }).catch(() => {})
    if (isHelperAlive(pid)) {
      try {
        process.kill(pid, 'SIGTERM')
      } catch {
        // The helper may have just exited.
      }
      for (let attempt = 0; attempt < 20 && isPidAlive(pid); attempt += 1) {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 100))
      }
      if (isHelperAlive(pid)) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {
          // Already gone.
        }
      }
      await this.log(`stopped update preparation helper pid=${pid}`)
    }
    if (Number.isInteger(pid) && pid > 0 && state.stagedVersion !== null) {
      const temp = this.prepareTempAppPath(state.stagedVersion, pid)
      if (temp !== null) await rm(temp, { recursive: true, force: true }).catch(() => {})
    }
    if (removePrepared && state.stagedVersion !== null) {
      const prepared = this.preparedAppPath(state.stagedVersion)
      if (prepared !== null) await rm(prepared, { recursive: true, force: true }).catch(() => {})
    }
    state.preparePid = null
  }

  async ensurePreparation(state, installedVersion) {
    if (state.stagedVersion === null || state.stagedDmgPath === null || state.stagedSha256 === null) return false
    if (!isNewerVersion(state.stagedVersion, installedVersion)) return false
    if (state.installedVersionAtStage !== installedVersion) {
      await this.log(`not preparing update: staged for ${state.installedVersionAtStage}, installed is ${installedVersion}`)
      return false
    }
    if (!(await fileExists(state.stagedDmgPath))) {
      await this.log('not preparing update: staged DMG is missing')
      return false
    }
    const pid = Number(state.preparePid)
    if (isHelperAlive(pid)) return true
    if (await this.isPreparedApp(state.stagedVersion)) {
      state.preparePid = null
      return true
    }
    if (state.preparePid !== null) {
      await this.stopPreparation(state, true)
    } else if (this.appPath !== undefined) {
      const prepared = this.preparedAppPath(state.stagedVersion)
      if (prepared !== null) await rm(prepared, { recursive: true, force: true }).catch(() => {})
    }
    const appPath = this.requireAppPath()
    await stat(this.helperPath)
    await rm(this.prepareProgressPath, { force: true }).catch(() => {})
    const environment = {
      ...process.env,
      HELPER_MODE: 'prepare',
      APP_PATH: appPath,
      DMG_PATH: state.stagedDmgPath,
      EXPECTED_VERSION: state.stagedVersion,
      EXPECTED_CURRENT_VERSION: state.installedVersionAtStage,
      EXPECTED_SHA256: state.stagedSha256,
      CACHE_DIR: this.cacheDir,
      RELAUNCH_AFTER_INSTALL: '0',
      REQUEST_QUIT_AFTER_STAGE: '0',
    }
    const child = spawn('/bin/bash', [this.helperPath], {
      cwd: this.cacheDir,
      env: environment,
      detached: true,
      stdio: 'ignore',
    })
    if (child.pid === undefined) throw new Error('The update preparation helper did not start')
    await new Promise((resolveSpawn, rejectSpawn) => {
      child.once('error', rejectSpawn)
      child.once('spawn', resolveSpawn)
    })
    child.unref()
    state.preparePid = child.pid
    await this.log(`spawned update preparation helper pid=${child.pid} for ${state.stagedVersion}`)
    return true
  }

  async ensureHelper(state, installedVersion, policy) {
    if (state.stagedVersion === null) return false
    if (!this.isVersionAllowed(state.stagedVersion, policy.includePrerelease)) {
      await this.log('not starting helper: prerelease updates are disabled because the native update channel is stable')
      return false
    }
    if (!isNewerVersion(state.stagedVersion, installedVersion)) return false
    if (state.installedVersionAtStage !== installedVersion) {
      await this.log(`not starting helper: staged for ${state.installedVersionAtStage}, installed is ${installedVersion}`)
      return false
    }
    if (state.preparePid !== null && isHelperAlive(Number(state.preparePid))) {
      await this.log('not starting helper: update preparation is still running')
      return false
    }
    if (!(await this.isPreparedApp(state.stagedVersion))) {
      await this.log('not starting helper: prepared app is missing or invalid')
      return false
    }
    const pid = Number(state.helperPid)
    if (isHelperAlive(pid)) return true
    state.helperPid = null
    const appPath = this.requireAppPath()
    await stat(this.helperPath)
    const environment = {
      ...process.env,
      HELPER_MODE: 'apply',
      APP_PATH: appPath,
      EXPECTED_VERSION: state.stagedVersion,
      EXPECTED_CURRENT_VERSION: state.installedVersionAtStage,
      CACHE_DIR: this.cacheDir,
      RELAUNCH_AFTER_INSTALL: this.settings.relaunchAfterInstall ? '1' : '0',
      REQUEST_QUIT_AFTER_STAGE: this.settings.relaunchAfterInstall ? '1' : '0',
    }
    const child = spawn('/bin/bash', [this.helperPath], {
      cwd: this.cacheDir,
      env: environment,
      detached: true,
      stdio: 'ignore',
    })
    if (child.pid === undefined) throw new Error('The update helper did not start')
    await new Promise((resolveSpawn, rejectSpawn) => {
      child.once('error', rejectSpawn)
      child.once('spawn', resolveSpawn)
    })
    child.unref()
    state.helperPid = child.pid
    await this.log(`spawned update helper pid=${child.pid} for ${state.stagedVersion}`)
    return true
  }

  async dropDisallowedStagedUpdate(state, policy) {
    if (state.stagedVersion === null || this.isVersionAllowed(state.stagedVersion, policy.includePrerelease)) return false
    // Do not interrupt an installation that the user already started.
    if (state.helperPid !== null && isHelperAlive(Number(state.helperPid))) return false
    const staged = state.stagedVersion
    await this.stopHelper(state)
    await this.stopPreparation(state, true)
    if (state.stagedDmgPath !== null) await rm(state.stagedDmgPath, { force: true }).catch(() => {})
    state.stagedVersion = null
    state.stagedDmgPath = null
    state.stagedSha256 = null
    state.stagedTag = null
    state.stagedCommit = null
    state.stagedAt = null
    state.installedVersionAtStage = null
    state.helperPid = null
    state.preparePid = null
    state.lastCheckResult = 'no-stable-release'
    state.lastCheckError = null
    await this.cleanDownloads(null)
    await this.log(`discarded staged prerelease ${staged} because the native update channel is stable`)
    return true
  }

  async reconcileState(state, runtimeVersion, installedVersion, policy = null) {
    const releasePolicy = policy ?? await this.getReleasePolicy()
    // Once the relaunched app catches up, the restart notice is no longer needed.
    if (state.pendingRestartVersion !== null && !isNewerVersion(state.pendingRestartVersion, runtimeVersion)) {
      state.pendingRestartVersion = null
      state.pendingRestartAt = null
    }

    if (state.stagedVersion !== null && !this.isVersionAllowed(state.stagedVersion, releasePolicy.includePrerelease)) {
      await this.dropDisallowedStagedUpdate(state, releasePolicy)
    }

    if (state.stagedVersion === null) {
      if (state.helperPid !== null) {
        if (isHelperAlive(Number(state.helperPid))) await this.stopHelper(state)
        else state.helperPid = null
      }
      if (state.preparePid !== null) await this.stopPreparation(state, false)
      state.lastApplyResult = (await this.readLastApply()) ?? state.lastApplyResult
      return
    }

    if (!isNewerVersion(state.stagedVersion, installedVersion)) {
      if (state.helperPid !== null && isHelperAlive(Number(state.helperPid))) await this.stopHelper(state)
      await this.stopPreparation(state, true)
      const staged = state.stagedVersion
      state.appliedVersion = staged
      state.appliedAt = isoNow()
      state.lastApplyResult = (await this.readLastApply()) ?? `applied ${staged}`
      state.cancelledVersion = null
      if (isNewerVersion(staged, runtimeVersion)) {
        state.pendingRestartVersion = staged
        state.pendingRestartAt = isoNow()
        await this.log(`update ${staged} is installed on disk; quit and relaunch DSH to finish`)
      } else {
        state.pendingRestartVersion = null
        state.pendingRestartAt = null
        await this.log(`update ${staged} is now installed and running`)
      }
      if (state.stagedDmgPath !== null) await rm(state.stagedDmgPath, { force: true }).catch(() => {})
      state.stagedVersion = null
      state.stagedDmgPath = null
      state.stagedSha256 = null
      state.stagedTag = null
      state.stagedCommit = null
      state.stagedAt = null
      state.installedVersionAtStage = null
      state.helperPid = null
      state.preparePid = null
      await this.cleanDownloads(null)
      return
    }

    // A verified newer download waits for the user's Update click. Keep it staged.
    if (state.helperPid !== null && !isHelperAlive(Number(state.helperPid))) state.helperPid = null
    if (state.preparePid !== null && !isHelperAlive(Number(state.preparePid))) {
      await this.stopPreparation(state, false)
    }
    if (state.stagedDmgPath === null || !(await fileExists(state.stagedDmgPath))) {
      if (state.helperPid !== null && isHelperAlive(Number(state.helperPid))) await this.stopHelper(state)
      await this.stopPreparation(state, true)
      const staged = state.stagedVersion
      state.stagedVersion = null
      state.stagedDmgPath = null
      state.stagedSha256 = null
      state.stagedTag = null
      state.stagedCommit = null
      state.stagedAt = null
      state.installedVersionAtStage = null
      state.helperPid = null
      state.preparePid = null
      state.lastCheckResult = 'error'
      state.lastCheckError = `Staged update ${staged} is missing its DMG; run intel_updater_check to download it again.`
      await this.cleanDownloads(null)
      await this.log(`staged update ${staged} is missing its DMG; cleared`)
    }
  }

  async reconcile() {
    await this.ensureDirs()
    const state = await this.readState()
    const runtimeVersion = await this.getCurrentVersion()
    const installedVersion = (await this.getDiskVersion()) ?? runtimeVersion
    const policy = await this.getReleasePolicy()
    await this.reconcileState(state, runtimeVersion, installedVersion, policy)
    if (!this.disabled && state.stagedVersion !== null
      && (state.helperPid === null || !isHelperAlive(Number(state.helperPid)))) {
      try {
        await this.ensurePreparation(state, installedVersion)
      } catch (error) {
        await this.log(`starting update preparation failed: ${errorText(error)}`)
      }
    }
    await this.writeState(state)
  }

  async getPublicStatus() {
    let state
    try {
      state = await this.readState()
    } catch {
      state = emptyState()
    }
    let runningVersion = null
    try {
      runningVersion = await this.getCurrentVersion()
    } catch {
      runningVersion = null
    }
    const onDiskVersion = (await this.getDiskVersion()) ?? null
    const installedVersion = onDiskVersion ?? runningVersion
    const lastApply = (await this.readLastApply()) ?? state.lastApplyResult
    let pendingRestart = state.pendingRestartVersion
    if (pendingRestart !== null && runningVersion !== null) {
      try {
        if (!isNewerVersion(pendingRestart, runningVersion)) pendingRestart = null
      } catch {
        // Keep the recorded state when either version cannot be compared.
      }
    }
    if (pendingRestart === null && state.stagedVersion !== null && onDiskVersion !== null && runningVersion !== null) {
      try {
        if (!isNewerVersion(state.stagedVersion, onDiskVersion) && isNewerVersion(state.stagedVersion, runningVersion)) {
          pendingRestart = state.stagedVersion
        }
      } catch {
        // Keep the recorded state when either version cannot be compared.
      }
    }
    const policy = await this.getReleasePolicy()
    const includePrerelease = policy.includePrerelease === true
    const helperRunning = state.helperPid !== null && isHelperAlive(Number(state.helperPid))
    const prepareRunning = state.preparePid !== null && isHelperAlive(Number(state.preparePid))
    const prepareProgress = prepareRunning ? await this.readPrepareProgress() : null
    const stagedFileExists = state.stagedVersion !== null && state.stagedDmgPath !== null && await fileExists(state.stagedDmgPath)
    const stagedVersion = stagedFileExists ? state.stagedVersion : null
    const stagedAllowed = stagedVersion !== null && (includePrerelease || !isPrereleaseVersion(stagedVersion))
    const prepared = stagedAllowed && await this.isPreparedApp(stagedVersion)
    const updateReady = stagedVersion !== null
      && stagedAllowed
      && prepared
      && !helperRunning
      && !prepareRunning
      && pendingRestart === null
      && installedVersion !== null
      && isNewerVersion(stagedVersion, installedVersion)
    const preparingUpdate = stagedVersion !== null
      && stagedAllowed
      && !updateReady
      && !helperRunning
      && pendingRestart === null
      && installedVersion !== null
      && isNewerVersion(stagedVersion, installedVersion)
    const latestIsNewer = state.lastCheckResult !== 'no-stable-release'
      && state.latestVersion !== null
      && installedVersion !== null
      && (includePrerelease || !isPrereleaseVersion(state.latestVersion))
      && isNewerVersion(state.latestVersion, installedVersion)
    const pluginVersion = await this.readPluginVersion()
    const pluginUpdateAvailable = state.pluginLatestVersion !== null
      && pluginVersion !== null
      && isNewerVersion(state.pluginLatestVersion, pluginVersion)
    return {
      runningVersion,
      onDiskVersion,
      installedVersion,
      repository: this.settings.repository,
      updateChannel: policy.channel,
      includePrerelease,
      updateChannelError: policy.error,
      lastCheckAt: state.lastCheckAt,
      lastCheckResult: state.lastCheckResult,
      lastCheckError: state.lastCheckError,
      latestVersion: state.latestVersion,
      latestTag: state.latestTag,
      latestCommit: state.latestCommit,
      latestPublishedAt: state.latestPublishedAt,
      latestIsNewer,
      stagedVersion,
      stagedDmgPath: stagedVersion === null ? null : state.stagedDmgPath,
      stagedSha256: stagedVersion === null ? null : state.stagedSha256,
      helperPid: helperRunning ? state.helperPid : null,
      helperRunning,
      preparePid: prepareRunning ? state.preparePid : null,
      prepareRunning,
      prepareProgress: prepareProgress === null ? null : prepareProgress.percent,
      prepareStage: prepareProgress === null ? null : prepareProgress.stage,
      preparedVersion: prepared ? stagedVersion : null,
      preparingUpdate,
      pendingRestartVersion: pendingRestart,
      updateReady,
      appliedVersion: state.appliedVersion,
      appliedAt: state.appliedAt,
      cancelledVersion: state.cancelledVersion,
      lastApplyResult: lastApply,
      backupPath: join(this.backupsDir, 'previous.app'),
      appPath: this.appPath ?? null,
      supported: this.supported,
      pluginVersion,
      pluginRepository: this.settings.pluginRepository,
      pluginAutoUpdate: this.settings.pluginAutoUpdate === true,
      pluginLatestVersion: state.pluginLatestVersion,
      pluginLatestTag: state.pluginLatestTag,
      pluginLatestPublishedAt: state.pluginLatestPublishedAt,
      pluginLastCheckAt: state.pluginLastCheckAt,
      pluginLastCheckResult: state.pluginLastCheckResult,
      pluginLastCheckError: state.pluginLastCheckError,
      pluginUpdateAvailable,
      pluginUpdating: this.pluginUpdating,
      pluginUpdatedAt: state.pluginUpdatedAt,
      pluginUpdatedFrom: state.pluginUpdatedFrom,
      pluginUpdatedTo: state.pluginUpdatedTo,
      pluginBackupPath: state.pluginBackupPath,
      pluginLastUpdateResult: state.pluginLastUpdateResult,
      checkOnStartup: this.settings.checkOnStartup,
      startupDelaySeconds: this.settings.startupDelaySeconds,
      checkIntervalMinutes: this.settings.checkIntervalMinutes,
      relaunchAfterInstall: this.settings.relaunchAfterInstall,
    }
  }

  async describe() {
    const status = await this.getPublicStatus()
    const resultLabels = {
      checking: 'checking',
      'up-to-date': 'up to date',
      'update-available': 'downloading an update',
      staged: 'update downloaded, preparing or ready to install',
      cancelled: 'cancelled by user',
      'no-release': 'no matching release',
      'no-stable-release': 'no newer stable release available (prereleases skipped)',
      error: 'failed',
    }
    const minutes = status.checkIntervalMinutes
    const lines = [
      'DSH Intel Mac updater',
      `Running DSH: ${status.runningVersion ?? 'unavailable'}`,
      `On-disk app: ${status.onDiskVersion ?? 'unavailable'}`,
    ]
    if (status.pendingRestartVersion !== null) {
      lines.push(`Pending restart: ${status.pendingRestartVersion} is installed on disk; quit and relaunch DSH to finish.`)
    }
    if (status.helperRunning) {
      lines.push(`Update installation: requested for ${status.stagedVersion ?? 'the downloaded update'}; helper pid ${status.helperPid} is installing it${status.relaunchAfterInstall ? ' and will reopen DSH' : ''}.`)
    } else if (status.preparingUpdate) {
      const progress = typeof status.prepareProgress === 'number' ? ` (${status.prepareProgress}%)` : ''
      lines.push(`Update preparation: ${status.stagedVersion} is downloaded; the replacement is being prepared${progress}${status.preparePid === null ? '' : ` (helper pid ${status.preparePid})`}. The action button will appear in Settings > General > Version and updates when it is ready.`)
    } else if (status.updateReady) {
      lines.push(`Update ready: ${status.stagedVersion} is prepared; click Install and Restart in Settings > General > Version and updates to ${status.relaunchAfterInstall ? 'quit and restart DSH immediately' : 'start installation'}.`)
    }
    lines.push(
      `Source repository: ${status.repository}`,
      `Auto-check: ${status.checkOnStartup ? 'on at startup' : 'off at startup'}; every ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`,
      `Automatic download: on while the plugin is enabled; updates prepare in the background${status.relaunchAfterInstall ? '; DSH quits and reopens after clicking Update' : ''}`,
      `Update channel: ${status.updateChannel} (prereleases ${status.includePrerelease ? 'included' : 'skipped'})`,
      ...(status.updateChannelError === null ? [] : [`Update channel read error: ${status.updateChannelError}`]),
      `Last check: ${status.lastCheckAt ?? 'never'}${status.lastCheckResult === null ? '' : ` (${resultLabels[status.lastCheckResult] ?? status.lastCheckResult})`}${status.lastCheckError === null ? '' : ` - ${status.lastCheckError}`}`,
      `Latest release: ${status.latestVersion ?? 'not checked'}${status.latestTag === null ? '' : ` (${status.latestTag}${status.latestCommit === null ? '' : `, commit ${status.latestCommit.slice(0, 12)}`})`}`,
    )
    if (status.stagedVersion === null && status.pendingRestartVersion === null && !status.helperRunning) {
      lines.push('Staged update: none')
    } else if (status.preparingUpdate) {
      lines.push(`Staged update: ${status.stagedVersion} is preparing; the action button will appear when the replacement is ready.`)
    }
    if (status.cancelledVersion !== null) {
      lines.push(`Cancelled version: ${status.cancelledVersion} (automatic retry skipped; intel_updater_check retries it)`)
    }
    lines.push(`Last applied update: ${status.lastApplyResult ?? 'none recorded'}`)
    lines.push(`Backup of previous app: ${status.backupPath}`)
    if (status.pluginVersion !== null) lines.push(`Plugin version: ${status.pluginVersion}`)
    lines.push(
      `Plugin repository: ${status.pluginRepository}`,
      `Plugin auto-update: ${status.pluginAutoUpdate ? 'on' : 'off'}`,
      `Last plugin check: ${status.pluginLastCheckAt ?? 'never'}${status.pluginLastCheckResult === null ? '' : ` (${status.pluginLastCheckResult})`}${status.pluginLastCheckError === null ? '' : ` - ${status.pluginLastCheckError}`}`,
      `Latest plugin release: ${status.pluginLatestVersion ?? 'not checked'}${status.pluginLatestTag === null ? '' : ` (${status.pluginLatestTag})`}`,
      `Plugin update: ${status.pluginUpdating ? 'in progress' : status.pluginLastUpdateResult ?? (status.pluginUpdateAvailable ? `${status.pluginLatestVersion} available` : 'none recorded')}`,
    )
    if (!status.supported) lines.push('Platform: unsupported (Intel macOS x64 only)')
    if (status.appPath !== null) lines.push(`App path: ${status.appPath}`)
    lines.push(`State and logs: ${this.cacheDir}`)
    return lines.join('\n')
  }

  async runCheck(trigger = 'manual') {
    await this.ensureDirs()
    const state = await this.readState()
    const runtimeVersion = await this.getCurrentVersion()
    if (!this.supported) throw new Error('The Intel updater only supports macOS x64 (Intel) DSH Desktop builds')
    this.requireAppPath()
    const installedVersion = (await this.getDiskVersion()) ?? runtimeVersion
    const policy = await this.getReleasePolicy()
    if (policy.error !== null) await this.log(`native update channel unavailable; assuming stable: ${policy.error}`)

    await this.reconcileState(state, runtimeVersion, installedVersion, policy)
    if (this.disabled) throw new Error('Update check cancelled because the plugin was disabled')
    if (state.helperPid !== null && isHelperAlive(Number(state.helperPid))) {
      await this.writeState(state)
      await this.log('check skipped: update installation is already pending')
      return `Update ${state.stagedVersion ?? 'installation'} is already requested; quit and relaunch DSH to finish.`
    }
    state.lastCheckAt = isoNow()
    state.lastCheckResult = 'checking'
    state.lastCheckError = null
    await this.writeState(state)
    await this.log(`check started (running ${runtimeVersion}; on disk ${installedVersion})`)

    try {
      const { found, skipped } = await this.findCandidate(policy)
      if (this.disabled) throw new Error('Update check cancelled because the plugin was disabled')
      if (found === null) {
        if (skipped !== null) {
          state.lastCheckResult = 'no-stable-release'
          state.lastCheckError = null
          state.latestVersion = skipped.version
          state.latestTag = skipped.tag
          state.latestCommit = null
          state.latestPublishedAt = typeof skipped.release.published_at === 'string' ? skipped.release.published_at : null
          state.latestDmgName = skipped.dmg.name
          await this.writeState(state)
          await this.log(`check finished: no newer stable release available; skipped prerelease ${skipped.version} because the native update channel is stable`)
          return `Up to date. No newer stable release is available under the current update channel; skipped prerelease ${skipped.version}. Installed on disk: ${installedVersion}.`
        }
        state.lastCheckResult = 'no-release'
        state.lastCheckError = null
        await this.writeState(state)
        await this.log('check finished: no complete Intel x64 release found')
        return `Checked ${this.settings.repository}; no complete Intel x64 release is available. Installed on disk: ${installedVersion}.`
      }
      const { candidate, source, sourceText } = found
      state.latestVersion = source.version
      state.latestTag = candidate.tag
      state.latestCommit = source.commit
      state.latestPublishedAt = typeof candidate.release.published_at === 'string' ? candidate.release.published_at : null
      state.latestDmgName = candidate.dmg.name

      if (!isNewerVersion(source.version, installedVersion)) {
        state.lastCheckResult = 'up-to-date'
        state.lastCheckError = null
        await this.writeState(state)
        await this.log(`check finished: up to date (on disk ${installedVersion}; running ${runtimeVersion})`)
        const restartNote = isNewerVersion(installedVersion, runtimeVersion)
          ? ` The on-disk app is newer than the running process (${runtimeVersion}); quit and relaunch DSH to finish the pending restart.`
          : ''
        return `Up to date. Installed on disk: ${installedVersion}; latest release is ${source.version}.${restartNote}`
      }

      if (state.cancelledVersion === source.version && trigger !== 'manual') {
        state.lastCheckResult = 'cancelled'
        state.lastCheckError = null
        await this.writeState(state)
        await this.log(`check finished: ${source.version} was cancelled; automatic retry skipped`)
        return `Version ${source.version} was cancelled earlier; automatic staging is skipped. Run intel_updater_check to retry it.`
      }
      if (state.cancelledVersion !== null) state.cancelledVersion = null

      state.lastCheckResult = 'update-available'
      await this.writeState(state)
      await this.log(`update available: ${source.version} (${candidate.tag})`)

      if (state.stagedVersion === source.version && state.stagedDmgPath !== null && await fileExists(state.stagedDmgPath)) {
        state.installedVersionAtStage = installedVersion
        if (isHelperAlive(Number(state.helperPid)) === false) state.helperPid = null
        await this.ensurePreparation(state, installedVersion)
        state.lastCheckResult = 'staged'
        await this.writeState(state)
        const preparedNow = await this.isPreparedApp(source.version)
        await this.log(`check finished: ${source.version} already downloaded; ${preparedNow ? 'prepared' : 'preparing the replacement'}`)
        return preparedNow
          ? `Update ${source.version} is already downloaded and prepared. Click Install and Restart in Settings > General > Version and updates to quit and restart DSH immediately. Installed on disk is still ${installedVersion}.`
          : `Update ${source.version} is already downloaded; preparing the replacement in the background. The action button will appear in Settings > General > Version and updates when it is ready. Installed on disk is still ${installedVersion}.`
      }

      const checksums = parseChecksums(await this.fetchText(candidate.sums.browser_download_url))
      const dmgHash = checksums.get(candidate.dmg.name)
      if (dmgHash === undefined) throw new Error(`SHA256SUMS.txt has no entry for ${candidate.dmg.name}`)
      const sourceHash = checksums.get('source.json')
      if (sourceHash !== undefined) {
        const actualSourceHash = createHash('sha256').update(Buffer.from(sourceText, 'utf8')).digest('hex')
        if (actualSourceHash !== sourceHash) throw new Error('Downloaded source.json does not match SHA256SUMS.txt')
      }

      const safeName = basename(candidate.dmg.name)
      if (safeName === '' || safeName !== candidate.dmg.name) throw new Error('Unexpected DMG asset name')
      const destination = join(this.downloadsDir, safeName)
      await rm(`${destination}.part`, { force: true }).catch(() => {})
      const temporary = await this.downloadToFile(candidate.dmg.browser_download_url, destination)
      if (this.disabled) {
        await rm(temporary, { force: true }).catch(() => {})
        throw new Error('Update check cancelled because the plugin was disabled')
      }
      let actualHash
      try {
        actualHash = await this.sha256File(temporary)
      } catch (error) {
        await rm(temporary, { force: true }).catch(() => {})
        throw error
      }
      if (actualHash !== dmgHash) {
        await rm(temporary, { force: true }).catch(() => {})
        throw new Error('Downloaded DMG does not match the SHA-256 in SHA256SUMS.txt')
      }
      await this.verifyDmgContents(temporary, source.version)
      if (this.disabled) {
        await rm(temporary, { force: true }).catch(() => {})
        await rm(destination, { force: true }).catch(() => {})
        throw new Error('Update check cancelled because the plugin was disabled')
      }
      await rm(destination, { force: true }).catch(() => {})
      await rename(temporary, destination)
      if (this.disabled) {
        await rm(destination, { force: true }).catch(() => {})
        throw new Error('Update check cancelled because the plugin was disabled')
      }

      if (state.stagedVersion !== null) {
        await this.stopHelper(state)
        await this.stopPreparation(state, true)
      }
      state.stagedVersion = source.version
      state.stagedDmgPath = destination
      state.stagedSha256 = actualHash
      state.stagedTag = candidate.tag
      state.stagedCommit = source.commit
      state.stagedAt = isoNow()
      state.installedVersionAtStage = installedVersion
      state.helperPid = null
      state.preparePid = null
      state.cancelledVersion = null
      state.pendingRestartVersion = null
      state.pendingRestartAt = null
      state.lastCheckResult = 'staged'
      state.lastCheckError = null
      await this.ensurePreparation(state, installedVersion)
      await this.writeState(state)
      await this.cleanDownloads(destination)
      await this.log(`downloaded and verified ${source.version} (${candidate.tag}) at ${destination}`)

      await this.log(`check finished: ${source.version} downloaded; preparing the replacement in the background`)
      return `Update ${source.version} (${candidate.tag}, commit ${source.commit.slice(0, 12)}) downloaded and verified. Preparing the replacement in the background; the action button will appear when it is ready. Installed on disk is still ${installedVersion}.`
    } catch (error) {
      state.lastCheckResult = 'error'
      state.lastCheckError = errorText(error)
      if (this.rateLimitUntil > Date.now()) this.scheduleRateLimitRetry()
      await this.writeState(state).catch(() => {})
      await this.log(`check failed: ${state.lastCheckError}`)
      throw error
    }
  }

  async cancel() {
    await this.ensureDirs()
    const state = await this.readState()
    const runtimeVersion = await this.getCurrentVersion()
    const installedVersion = (await this.getDiskVersion()) ?? runtimeVersion
    const policy = await this.getReleasePolicy()
    await this.reconcileState(state, runtimeVersion, installedVersion, policy)
    if (state.pendingRestartVersion !== null) {
      await this.writeState(state)
      return `Update ${state.pendingRestartVersion} is already installed on disk; quit and relaunch DSH to finish. Nothing was cancelled.`
    }
    if (state.stagedVersion === null) {
      await this.writeState(state)
      return 'No staged update is pending.'
    }
    const version = state.stagedVersion
    await this.stopHelper(state)
    await this.stopPreparation(state, true)
    if (state.stagedDmgPath !== null) await rm(state.stagedDmgPath, { force: true }).catch(() => {})
    state.stagedVersion = null
    state.stagedDmgPath = null
    state.stagedSha256 = null
    state.stagedTag = null
    state.stagedCommit = null
    state.stagedAt = null
    state.installedVersionAtStage = null
    state.helperPid = null
    state.preparePid = null
    state.cancelledVersion = version
    state.lastCheckResult = 'cancelled'
    state.lastCheckError = null
    await this.writeState(state)
    await this.cleanDownloads(null)
    await this.log(`cancelled staged update ${version}`)
    return `Cancelled staged update ${version}. The installed app was not changed. Automatic retries for ${version} are skipped until a newer release appears; intel_updater_check retries it.`
  }

  async installStaged() {
    await this.ensureDirs()
    const state = await this.readState()
    const runtimeVersion = await this.getCurrentVersion()
    const installedVersion = (await this.getDiskVersion()) ?? runtimeVersion
    const policy = await this.getReleasePolicy()
    await this.reconcileState(state, runtimeVersion, installedVersion, policy)
    if (state.pendingRestartVersion !== null) {
      await this.writeState(state)
      return `Update ${state.pendingRestartVersion} is already installed on disk; quit and relaunch DSH to finish.`
    }
    if (state.stagedVersion === null) {
      await this.writeState(state)
      return 'No verified update is ready. Run the manual check or wait for automatic download.'
    }
    const version = state.stagedVersion
    if (!isNewerVersion(version, installedVersion)) {
      await this.writeState(state)
      return `Update ${version} is already installed on disk.`
    }
    if (state.helperPid !== null && isHelperAlive(Number(state.helperPid))) {
      await this.writeState(state)
      return `Update ${version} installation is already requested; quit and relaunch DSH to finish.`
    }
    if (state.preparePid !== null) {
      if (isHelperAlive(Number(state.preparePid))) {
        await this.writeState(state)
        return `Update ${version} is still being prepared; the action button will be available when it is ready.`
      }
      state.preparePid = null
    }
    state.installedVersionAtStage = installedVersion
    state.helperPid = null
    state.cancelledVersion = null
    state.lastCheckError = null
    try {
      const started = await this.ensureHelper(state, installedVersion, policy)
      if (!started) {
        const preparedNow = await this.isPreparedApp(version)
        if (!preparedNow) await this.ensurePreparation(state, installedVersion)
        await this.writeState(state)
        return preparedNow
          ? `Update ${version} is not ready to install yet; run intel_updater_check to refresh the update state.`
          : `Update ${version} is still being prepared; the action button will be available when it is ready.`
      }
      await this.writeState(state)
      await this.log(`user requested installation of ${version}`)
      return this.settings.relaunchAfterInstall
        ? `Update ${version} installation started. DSH will quit and restart automatically; confirm any quit prompt.`
        : `Update ${version} installation started. Quit and relaunch DSH to finish.`
    } catch (error) {
      state.lastCheckResult = 'error'
      state.lastCheckError = errorText(error)
      await this.writeState(state)
      await this.log(`starting the update helper failed: ${state.lastCheckError}`)
      throw error
    }
  }

  async cancelForDisable() {
    await this.ensureDirs()
    const state = await this.readState()
    await this.stopHelper(state)
    await this.stopPreparation(state, true)
    if (state.stagedDmgPath !== null) await rm(state.stagedDmgPath, { force: true }).catch(() => {})
    const staged = state.stagedVersion
    state.stagedVersion = null
    state.stagedDmgPath = null
    state.stagedSha256 = null
    state.stagedTag = null
    state.stagedCommit = null
    state.stagedAt = null
    state.installedVersionAtStage = null
    state.helperPid = null
    state.preparePid = null
    if (state.lastCheckResult === 'checking' || state.lastCheckResult === 'update-available' || state.lastCheckResult === 'staged') {
      state.lastCheckResult = 'cancelled'
    }
    state.lastCheckError = null
    await this.writeState(state, true)
    await this.cleanDownloads(null)
    await this.log(`plugin disabled; ${staged === null ? 'no staged update' : `cleared staged update ${staged}`} and stopped any update helpers`)
  }

  async handleDisable() {
    if (this.disabled) return
    this.disabled = true
    try {
      await this.cancelForDisable()
    } catch (error) {
      await this.log(`disable cleanup failed: ${errorText(error)}`)
    }
  }

  async refreshAfterSettingsChange() {
    if (this.runningCheck === null) {
      try {
        await this.reconcile()
      } catch (error) {
        await this.log(`settings reconciliation failed: ${errorText(error)}`)
      }
    }
    this.scheduleCheckAfterSettings()
  }

  scheduleCheckAfterSettings() {
    const run = () => {
      void this.check('manual').catch((error) => { void this.log(`automatic check after settings change failed: ${errorText(error)}`) })
    }
    const running = this.runningCheck
    if (running === null) run()
    else void running.then(run, run)
  }

  scheduleRateLimitRetry() {
    if (!(this.rateLimitUntil > Date.now())) return
    const delay = Math.min(CHECKER_INTERVAL_LIMIT_MS, Math.max(1000, this.rateLimitUntil - Date.now() + 2000))
    if (this.rateLimitRetryTimer !== undefined) clearTimeout(this.rateLimitRetryTimer)
    this.rateLimitRetryTimer = setTimeout(() => {
      this.rateLimitRetryTimer = undefined
      void this.check('interval').catch(() => {})
    }, delay)
    if (typeof this.rateLimitRetryTimer.unref === 'function') this.rateLimitRetryTimer.unref()
  }

  check(trigger = 'manual') {
    if (this.runningCheck !== null) return this.runningCheck
    if (trigger !== 'manual' && Date.now() < this.rateLimitUntil) {
      void this.log(`automatic ${trigger} check deferred: GitHub API rate limit cools down until ${new Date(this.rateLimitUntil).toISOString()}`)
      return Promise.resolve(`GitHub API rate limit reached; next request should work after ${new Date(this.rateLimitUntil).toISOString()}`)
    }
    const running = this.runCheck(trigger).finally(() => {
      this.runningCheck = null
    })
    this.runningCheck = running
    return running
  }
}

export function apply(ctx, config = {}) {
  const settings = resolveSettings(config)
  const updater = new IntelUpdater(ctx, settings)

  const statusTool = {
    name: 'intel_updater_status',
    description: 'Show the DSH Intel Mac updater state: running and on-disk DSH versions, pending restart, the native update channel and whether prerelease versions are included, latest checked DSH release, downloaded and prepared update state, helper processes, backup path, last apply result, plus the updater plugin version, its own update settings and latest plugin release.',
    parameters: noArguments(),
    output: textOutput(),
    host: 'independent',
    isConcurrencySafe: () => true,
    execute: async () => updater.describe(),
  }

  const checkTool = {
    name: 'intel_updater_check',
    description: 'Check the configured GitHub repository now for a newer Intel macOS DSH release, automatically download and verify it, and prepare the replacement app in the background. The native Desktop update channel controls version filtering: stable accepts only stable releases, while develop and unlocked nightly include alpha, beta, and rc prereleases. Preparing does not install, quit, or restart DSH; the user starts installation by clicking Install and Restart in Settings > General > Version and updates. Updates are unsigned and not notarized. May download hundreds of megabytes.',
    parameters: noArguments(),
    output: textOutput(),
    host: 'independent',
    isConcurrencySafe: () => false,
    execute: async () => {
      try {
        return await updater.check('manual')
      } catch (error) {
        return `Update check failed: ${errorText(error)}. Run intel_updater_status for the recorded state.`
      }
    },
  }

  const cancelTool = {
    name: 'intel_updater_cancel',
    description: 'Cancel a downloading, preparing, prepared, or pending DSH Intel Mac update: stop the preparation or installation helper, delete the downloaded DMG and prepared app, and suppress automatic retries for that version until a newer release appears. Does not change the installed app. A later intel_updater_check retries it.',
    parameters: noArguments(),
    output: textOutput(),
    host: 'independent',
    isConcurrencySafe: () => false,
    execute: async () => {
      try {
        return await updater.cancel()
      } catch (error) {
        return `Cancel failed: ${errorText(error)}`
      }
    },
  }

  const pluginCheckTool = {
    name: 'intel_updater_plugin_check',
    description: 'Check the configured GitHub repository for a newer release of the DSH Intel Mac updater plugin itself (not DSH). When pluginAutoUpdate is enabled, a newer plugin release is installed automatically. Downloads an HTTPS tarball from GitHub and may reload the plugin; the DSH app is not quit.',
    parameters: noArguments(),
    output: textOutput(),
    host: 'independent',
    isConcurrencySafe: () => false,
    execute: async () => {
      try {
        return await updater.checkPluginUpdate()
      } catch (error) {
        return `Plugin update check failed: ${errorText(error)}`
      }
    },
  }

  const pluginUpdateTool = {
    name: 'intel_updater_plugin_update',
    description: 'Download and install the latest stable release of the DSH Intel Mac updater plugin itself from its GitHub repository, then reload the plugin. Install the updated plugin after verifying its package name, version, and required files. Does not update or quit DSH.',
    parameters: noArguments(),
    output: textOutput(),
    host: 'independent',
    isConcurrencySafe: () => false,
    execute: async () => {
      try {
        return await updater.installPluginUpdate()
      } catch (error) {
        return `Plugin update failed: ${errorText(error)}`
      }
    },
  }

  ctx.effect(() => {
    const disposeStatus = ctx.tools.register(statusTool)
    const disposeCheck = ctx.tools.register(checkTool)
    const disposeCancel = ctx.tools.register(cancelTool)
    const disposePluginCheck = ctx.tools.register(pluginCheckTool)
    const disposePluginUpdate = ctx.tools.register(pluginUpdateTool)
    return () => {
      try {
        if (typeof disposePluginUpdate === 'function') disposePluginUpdate()
      } catch {
        // The registry may already have disposed it with the context.
      }
      try {
        if (typeof disposePluginCheck === 'function') disposePluginCheck()
      } catch {
        // The registry may already have disposed it with the context.
      }
      try {
        if (typeof disposeCancel === 'function') disposeCancel()
      } catch {
        // The registry may already have disposed it with the context.
      }
      try {
        if (typeof disposeCheck === 'function') disposeCheck()
      } catch {
        // The registry may already have disposed it with the context.
      }
      try {
        if (typeof disposeStatus === 'function') disposeStatus()
      } catch {
        // The registry may already have disposed it with the context.
      }
    }
  })

  ctx.on('plugin-manager/operation', (operation) => {
    if (operation === null || typeof operation !== 'object' || operation.phase !== 'started') return
    const disablingPlugin = operation.reason === 'plugin'
      && operation.target === 'include:dsh-intel-updater'
      && operation.enabled === false
    const disablingBundle = operation.reason === 'bundle'
      && operation.target === '@local/dsh-intel-updater'
      && operation.enabled === false
    const removingBundle = operation.reason === 'remove'
      && operation.target === '@local/dsh-intel-updater'
    if (disablingPlugin || disablingBundle || removingBundle) {
      void updater.handleDisable()
    }
  })

  // The Web server can activate after this plugin during a clean start (notably on 0.4.0-rc.2).
  // Wait for it through Cordis injection instead of reading it once at apply time.
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => {
      const sendJson = (res, status, payload) => {
        res.writeHead(status, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        })
        res.end(JSON.stringify(payload))
      }
      const readJsonBody = async (req) => {
        const chunks = []
        let size = 0
        for await (const chunk of req) {
          size += chunk.length
          if (size > 8192) throw new Error('Request body is too large')
          chunks.push(chunk)
        }
        if (size === 0) return {}
        return JSON.parse(Buffer.concat(chunks).toString('utf8'))
      }
      const handler = async (req, res) => {
        try {
          const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
          if (pathname === '/dsh-intel-updater/status' && req.method === 'GET') {
            sendJson(res, 200, await updater.getPublicStatus())
            return
          }
          if (req.method !== 'POST') {
            sendJson(res, 405, { ok: false, error: 'Method not allowed' })
            return
          }
          if (req.headers['x-dsh-intel-updater'] !== '1') {
            sendJson(res, 403, { ok: false, error: 'Missing updater request header' })
            return
          }
          if (pathname === '/dsh-intel-updater/channel-changed') {
            await updater.refreshAfterSettingsChange()
            sendJson(res, 200, { ok: true, message: 'Native update channel change observed.', status: await updater.getPublicStatus() })
            return
          }
          if (pathname === '/dsh-intel-updater/check') {
            const message = await updater.check('manual')
            sendJson(res, 200, { ok: true, message, status: await updater.getPublicStatus() })
            return
          }
          if (pathname === '/dsh-intel-updater/update') {
            const message = await updater.installStaged()
            sendJson(res, 200, { ok: true, message, status: await updater.getPublicStatus() })
            return
          }
          if (pathname === '/dsh-intel-updater/cancel') {
            const message = await updater.cancel()
            sendJson(res, 200, { ok: true, message, status: await updater.getPublicStatus() })
            return
          }
          if (pathname === '/dsh-intel-updater/plugin-check') {
            const message = await updater.checkPluginUpdate()
            const status = await updater.getPublicStatus().catch(() => null)
            sendJson(res, 200, { ok: true, message, status })
            return
          }
          if (pathname === '/dsh-intel-updater/plugin-update') {
            const message = await updater.installPluginUpdate()
            const status = await updater.getPublicStatus().catch(() => null)
            sendJson(res, 200, { ok: true, message, status })
            return
          }
          if (pathname === '/dsh-intel-updater/plugin-auto-update') {
            let body
            try {
              body = await readJsonBody(req)
            } catch (error) {
              sendJson(res, 400, { ok: false, error: errorText(error) })
              return
            }
            if (body === null || typeof body !== 'object' || typeof body.pluginAutoUpdate !== 'boolean') {
              sendJson(res, 400, { ok: false, error: 'pluginAutoUpdate must be a boolean' })
              return
            }
            const message = await updater.setPluginAutoUpdateSetting(body.pluginAutoUpdate, ctx.get('configEditor'), ctx.fiber?.entry)
            sendJson(res, 200, { ok: true, message, status: await updater.getPublicStatus() })
            return
          }
          sendJson(res, 404, { ok: false, error: 'Not found' })
        } catch (error) {
          const status = await updater.getPublicStatus().catch(() => null)
          sendJson(res, 500, { ok: false, error: errorText(error), status })
        }
      }
      const dispose = webCtx.webServer.register({
        kind: 'prefix',
        path: '/dsh-intel-updater',
        auth: 'required',
        handler,
      })
      return () => {
        if (typeof dispose === 'function') dispose()
      }
    })
  })

  ctx.effect(() => {
    if (!updater.supported || updater.appPath === undefined) return () => {}
    const timers = []
    if (settings.checkOnStartup) {
      const timer = setTimeout(() => {
        void updater.check('startup').catch((error) => { void updater.log(`automatic startup check failed: ${errorText(error)}`) })
      }, Math.min(CHECKER_INTERVAL_LIMIT_MS, settings.startupDelaySeconds * 1000))
      if (typeof timer.unref === 'function') timer.unref()
      timers.push({ timer, interval: false })
    }
    const timer = setInterval(() => {
      void updater.check('interval').catch((error) => { void updater.log(`automatic interval check failed: ${errorText(error)}`) })
    }, Math.min(CHECKER_INTERVAL_LIMIT_MS, settings.checkIntervalMinutes * 60_000))
    if (typeof timer.unref === 'function') timer.unref()
    timers.push({ timer, interval: true })
    const pluginTimer = setInterval(() => {
      void updater.runPluginAutoUpdateCheck().catch((error) => { void updater.log(`automatic plugin update check failed: ${errorText(error)}`) })
    }, Math.min(CHECKER_INTERVAL_LIMIT_MS, settings.checkIntervalMinutes * 60_000))
    if (typeof pluginTimer.unref === 'function') pluginTimer.unref()
    timers.push({ timer: pluginTimer, interval: true })
    void updater.reconcile().catch((error) => { void updater.log(`startup reconciliation failed: ${errorText(error)}`) })
    if (settings.pluginAutoUpdate === true) {
      const pluginStartupTimer = setTimeout(() => {
        void updater.runPluginAutoUpdateCheck().catch((error) => { void updater.log(`automatic plugin update check failed: ${errorText(error)}`) })
      }, Math.min(CHECKER_INTERVAL_LIMIT_MS, settings.startupDelaySeconds * 1000))
      if (typeof pluginStartupTimer.unref === 'function') pluginStartupTimer.unref()
      timers.push({ timer: pluginStartupTimer, interval: false })
      }
    return () => {
      for (const entry of timers) {
        if (entry.interval) clearInterval(entry.timer)
        else clearTimeout(entry.timer)
      }
    }
  })
}
