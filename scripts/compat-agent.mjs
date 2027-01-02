#!/usr/bin/env node
/**
 * DSH Intel Mac updater — cloud compatibility agent.
 *
 * Runs in GitHub Actions when a new DSH release appears. It:
 *   1. checks the plugin's `engines.dsh` range and (when a DSH CLI is
 *      available) runs the real DSH runtime against the plugin;
 *   2. if the range excludes the new DSH version, widens it deterministically;
 *   3. if the real runtime still rejects the plugin, asks an OpenAI-compatible
 *      chat completions endpoint for a complete-file fix, applies it, validates
 *      and retries (up to 2 attempts);
 *   4. bumps the plugin version, updates USER_AGENT and writes release notes.
 *
 * The workflow commits the result, pushes a tag and creates the GitHub
 * Release. No third-party packages are required.
 */

import { existsSync, readFileSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compareVersions, evaluateCompatibility, parseVersion, satisfiesRange } from './compat-check.mjs'

export const AI_ALLOWED_FILES = [
  'index.js', 'client.js', 'lib.js', 'cordis.patch.yml',
  'locale/zh.json', 'locale/en.json', 'README.md', 'README.en.md', 'apply-update.sh',
]
const MAX_FILE_CHARS = 220_000

export function computeWidenedRange(currentRange, targetVersion) {
  const target = parseVersion(targetVersion)
  if (target === null) throw new Error(`Invalid DSH version: ${targetVersion}`)
  let lower = null
  if (typeof currentRange === 'string') {
    const trimmed = currentRange.trim()
    if (trimmed.startsWith('^')) lower = trimmed.slice(1)
    else {
      const match = /(?:^|\s)>=\s*([^\s]+)/.exec(trimmed)
      if (match) lower = match[1]
      else if (parseVersion(trimmed) !== null) lower = trimmed
    }
  }
  if (lower === null || parseVersion(lower) === null) lower = targetVersion
  if (compareVersions(lower, targetVersion) > 0) lower = targetVersion
  if (target.prerelease.length > 0) {
    // Verified only against this prerelease: allow earlier versions plus this exact
    // prerelease line, but not the next stable release or a higher minor.
    return `>=${lower} <=${targetVersion}`
  }
  const upper = target.major === 0 ? `0.${target.minor + 1}.0-0` : `${target.major + 1}.0.0-0`
  return `>=${lower} <${upper}`
}

export function computeNextVersion(currentVersion, targetDshVersion) {
  const current = parseVersion(currentVersion)
  const target = parseVersion(targetDshVersion)
  if (current === null || target === null) throw new Error(`Invalid version: ${currentVersion} / ${targetDshVersion}`)
  // A prerelease DSH target only proves compatibility with that exact prerelease line,
  // so never jump the plugin's minor/major to mirror an unverified stable train.
  if (target.prerelease.length > 0) return `${current.major}.${current.minor}.${current.patch + 1}`
  if (target.major > current.major) return `${target.major}.0.0`
  if (target.major === current.major && target.minor > current.minor) return `${current.major}.${target.minor}.0`
  return `${current.major}.${current.minor}.${current.patch + 1}`
}

export const COMPATIBILITY_RECORD_FILE = 'dsh-compatibility.json'

/** Read the persisted compatibility declaration, returning an empty record when absent or malformed. */
export function readCompatibilityRecord(repoDir) {
  const empty = { schemaVersion: 1, pluginVersion: null, enginesDsh: null, verifiedDshVersions: [] }
  try {
    const parsed = JSON.parse(readFileSync(join(repoDir, COMPATIBILITY_RECORD_FILE), 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return empty
    const entries = Array.isArray(parsed.verifiedDshVersions)
      ? parsed.verifiedDshVersions.filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.version === 'string' && parseVersion(entry.version) !== null)
      : []
    return {
      schemaVersion: typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 1,
      pluginVersion: typeof parsed.pluginVersion === 'string' ? parsed.pluginVersion : null,
      enginesDsh: typeof parsed.enginesDsh === 'string' ? parsed.enginesDsh : null,
      verifiedDshVersions: entries,
    }
  } catch {
    return empty
  }
}

/**
 * Persist that `dshVersion` was verified against the plugin's current files.
 * Updates top-level pluginVersion/enginesDsh and appends or refreshes the
 * matching verified version entry. Returns whether the file changed.
 */
export async function recordVerifiedDshVersion(repoDir, { dshVersion, dshCommit, verifiedAt = new Date().toISOString() }) {
  const manifest = JSON.parse(readFileSync(join(repoDir, 'package.json'), 'utf8'))
  const pluginVersion = typeof manifest.version === 'string' ? manifest.version : null
  const enginesDsh = typeof manifest.engines?.dsh === 'string' ? manifest.engines.dsh : null
  if (pluginVersion === null || enginesDsh === null) throw new Error('package.json version or engines.dsh is missing')
  if (parseVersion(dshVersion) === null) throw new Error(`Invalid DSH version: ${dshVersion}`)
  const record = readCompatibilityRecord(repoDir)
  const next = {
    schemaVersion: 1,
    pluginVersion,
    enginesDsh,
    verifiedDshVersions: [...record.verifiedDshVersions],
  }
  const index = next.verifiedDshVersions.findIndex((entry) => entry.version === dshVersion && entry.pluginVersion === pluginVersion)
  const commit = typeof dshCommit === 'string' && dshCommit !== '' ? dshCommit : null
  if (index === -1) {
    next.verifiedDshVersions.push({
      version: dshVersion,
      pluginVersion,
      verifiedAt,
      ...(commit === null ? {} : { dshCommit: commit }),
    })
  } else {
    const existing = next.verifiedDshVersions[index]
    const existingCommit = typeof existing.dshCommit === 'string' ? existing.dshCommit : null
    if (commit !== null && commit !== existingCommit) {
      next.verifiedDshVersions[index] = {
        ...existing,
        dshCommit: commit,
        verifiedAt: existingCommit === null ? existing.verifiedAt ?? verifiedAt : verifiedAt,
      }
    }
  }
  next.verifiedDshVersions.sort((a, b) => compareVersions(b.version, a.version))
  const text = `${JSON.stringify(next, null, 2)}\n`
  let previous = null
  try { previous = readFileSync(join(repoDir, COMPATIBILITY_RECORD_FILE), 'utf8') } catch { previous = null }
  if (previous === text) return { changed: false, record: next }
  await writeFile(join(repoDir, COMPATIBILITY_RECORD_FILE), text)
  return { changed: true, record: next }
}

export function runStaticChecks(repoDir) {
  const errors = []
  const run = (command, args) => {
    const result = spawnSync(command, args, { cwd: repoDir, encoding: 'utf8', timeout: 60_000 })
    if (result.status !== 0) errors.push(`${command} ${args.join(' ')} failed: ${(result.stderr || result.stdout || '').trim().slice(0, 800)}`)
  }
  for (const file of ['index.js', 'client.js', 'lib.js', 'scripts/compat-check.mjs', 'scripts/compat-agent.mjs', 'scripts/latest-dsh.mjs']) {
    if (existsSync(join(repoDir, file))) run(process.execPath, ['--check', file])
  }
  if (existsSync(join(repoDir, 'apply-update.sh'))) run('/bin/bash', ['-n', 'apply-update.sh'])
  for (const file of ['package.json', 'locale/zh.json', 'locale/en.json']) {
    try {
      JSON.parse(readFileSync(join(repoDir, file), 'utf8'))
    } catch (error) {
      errors.push(`${file} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  try {
    const packageJson = JSON.parse(readFileSync(join(repoDir, 'package.json'), 'utf8'))
    if (packageJson.name !== '@local/dsh-intel-updater') errors.push('package.json name changed unexpectedly')
    if (typeof packageJson.version !== 'string' || parseVersion(packageJson.version) === null) errors.push('package.json version is not valid SemVer')
    if (typeof packageJson.engines?.dsh !== 'string') errors.push('package.json engines.dsh is missing')
  } catch (error) {
    errors.push(`package.json check failed: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (existsSync(join(repoDir, COMPATIBILITY_RECORD_FILE))) {
    try {
      const record = JSON.parse(readFileSync(join(repoDir, COMPATIBILITY_RECORD_FILE), 'utf8'))
      if (record === null || typeof record !== 'object' || Array.isArray(record)) errors.push('dsh-compatibility.json must be an object')
      else if (!Array.isArray(record.verifiedDshVersions)) errors.push('dsh-compatibility.json verifiedDshVersions must be an array')
      else if (record.verifiedDshVersions.some((entry) => entry === null || typeof entry !== 'object' || typeof entry.version !== 'string' || parseVersion(entry.version) === null)) {
        errors.push('dsh-compatibility.json verifiedDshVersions entries need valid SemVer version')
      }
    } catch (error) {
      errors.push(`dsh-compatibility.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const source = readFileSync(join(repoDir, 'client.js'), 'utf8')
  const block = (name) => {
    const start = source.indexOf(`const ${name} = {`)
    const end = source.indexOf('\n    }', start)
    return start === -1 || end === -1 ? '' : source.slice(start, end)
  }
  const keys = (text) => [...text.matchAll(/^\s{6}([A-Za-z0-9_]+):/gm)].map((match) => match[1])
  const zh = keys(block('zh'))
  const en = keys(block('en'))
  if (zh.length === 0 || en.length === 0 || zh.length !== en.length || zh.some((key) => !en.includes(key))) {
    errors.push(`client.js locale keys mismatch: zh=${zh.length} en=${en.length}`)
  }
  return errors
}

function extractJson(text) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const body = fenced !== null ? fenced[1] : text
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) throw new Error('Model response did not contain a JSON object')
  return JSON.parse(body.slice(start, end + 1))
}

function modelCandidates(explicit) {
  const list = explicit ? [explicit] : []
  if (process.env.AI_MODEL && !list.includes(process.env.AI_MODEL)) list.push(process.env.AI_MODEL)
  if (list.length === 0) list.push('gpt-4o-mini')
  return list
}

async function requestModelFix({ token, model, prompt, fetchImpl }) {
  const url = process.env.AI_API_URL || process.env.MODELS_API_URL || ''
  if (url === '') throw new Error('AI_API_URL is not configured; AI repair is unavailable')
  const candidates = modelCandidates(model)
  let lastError = null
  for (const candidate of candidates) {
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          model: candidate,
          temperature: 0.1,
          messages: [
            {
              role: 'system',
              content: 'You maintain a DSH plugin. Reply with a single JSON object only: {"summary": string, "files": [{"path": string, "content": string}]}. Include only files that change, with full new content. Never include markdown fences around the JSON.',
            },
            { role: 'user', content: prompt },
          ],
        }),
      })
      if (!response.ok) {
        const text = await response.text().catch(() => '')
        lastError = new Error(`model ${candidate} HTTP ${response.status}: ${text.slice(0, 400)}`)
        continue
      }
      const data = await response.json()
      const content = data?.choices?.[0]?.message?.content
      if (typeof content !== 'string' || content.trim() === '') {
        lastError = new Error(`model ${candidate} returned an empty response`)
        continue
      }
      const parsed = extractJson(content)
      if (!Array.isArray(parsed.files)) throw new Error('Model response has no files array')
      return { model: candidate, summary: typeof parsed.summary === 'string' ? parsed.summary : '', files: parsed.files }
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error))
    }
  }
  throw lastError ?? new Error('No AI model was available')
}

function buildPrompt({ repoDir, dshVersion, failure, attempt, previousError, filesToInclude }) {
  const extra = previousError ? `\nPrevious attempt failed validation:\n${previousError}\n` : ''
  const sections = filesToInclude.map((file) => {
    const text = readFileSync(join(repoDir, file), 'utf8')
    const trimmed = text.length > MAX_FILE_CHARS ? `${text.slice(0, MAX_FILE_CHARS)}\n...[truncated]...` : text
    return `### FILE ${file}\n${trimmed}\n`
  })
  return `The DSH Intel Mac updater plugin must remain compatible with DSH ${dshVersion} (target runtime). It currently failed the compatibility check.\n\nFailure details:\n${JSON.stringify(failure, null, 2)}\n\nAttempt ${attempt}. ${extra}\n\nRules:\n- Keep the plugin's package name @local/dsh-intel-updater.\n- Do not remove existing features: DSH app update flow, plugin self-update, Config schema, HTTP routes, tools, UI slots, locale dictionaries.\n- Keep Node >= 24 ESM code, no new dependencies.\n- Do not change package.json version; the workflow bumps it.\n- Return only changed files with full content. Paths must be from: ${AI_ALLOWED_FILES.join(', ')}.\n- Ensure client.js zh/en dictionary keys stay identical, JSON files stay valid, and apply-update.sh stays valid bash.\n\n${sections.join('\n')}`
}

function selectContextFiles(repoDir) {
  return AI_ALLOWED_FILES.filter((file) => file !== 'README.md' && file !== 'README.en.md' && file !== 'apply-update.sh' && existsSync(join(repoDir, file)))
}

async function applyModelFiles({ repoDir, files, snapshot }) {
  const errors = []
  for (const entry of files) {
    if (entry === null || typeof entry !== 'object') { errors.push('file entry is not an object'); continue }
    const path = entry.path
    if (typeof path !== 'string' || !AI_ALLOWED_FILES.includes(path)) { errors.push(`disallowed or invalid path: ${String(path)}`); continue }
    if (typeof entry.content !== 'string') { errors.push(`${path}: content is not a string`); continue }
    if (entry.content.length > MAX_FILE_CHARS * 2) { errors.push(`${path}: content too large`); continue }
    if (!Object.prototype.hasOwnProperty.call(snapshot, path)) snapshot[path] = existsSync(join(repoDir, path)) ? readFileSync(join(repoDir, path), 'utf8') : null
    await writeFile(join(repoDir, path), entry.content)
  }
  return errors
}

async function restoreSnapshot(repoDir, snapshot) {
  for (const [path, content] of Object.entries(snapshot)) {
    if (path === 'package.json') continue
    if (content === null) await rm(join(repoDir, path), { force: true }).catch(() => {})
    else await writeFile(join(repoDir, path), content)
  }
}

export async function runCompatAgent(options) {
  const repoDir = resolve(options.repoDir ?? process.cwd())
  const dshVersion = options.dshVersion
  const dshBin = options.dshBin || undefined
  const dryRun = options.dryRun === true
  const log = options.log ?? (() => {})
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const requestModel = options.requestModel ?? ((args) => requestModelFix({ token: options.token, model: options.model, prompt: args.prompt, fetchImpl }))

  const manifestPath = join(repoDir, 'package.json')
  const readManifest = () => JSON.parse(readFileSync(manifestPath, 'utf8'))
  const writeManifest = async (manifest) => writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

  const snapshot = {}
  const originalManifestText = readFileSync(manifestPath, 'utf8')
  const originalManifest = JSON.parse(originalManifestText)
  const restore = async () => {
    for (const [path, content] of Object.entries(snapshot)) {
      if (path === 'package.json') continue
      if (content === null) await rm(join(repoDir, path), { force: true }).catch(() => {})
      else await writeFile(join(repoDir, path), content)
    }
    await writeFile(manifestPath, originalManifestText)
  }

  let compatibility = evaluateCompatibility({ pluginDir: repoDir, dshVersion, dshBin })
  log(`initial compatibility with DSH ${dshVersion}: ${compatibility.ok ? 'compatible' : 'incompatible'} (range ${compatibility.range})`)
  if (compatibility.ok) {
    // Only a real DSH runtime verification counts as a declared adapter version.
    const verified = compatibility.smoke?.ok === true
    let compatibilityRecord = { changed: false, record: readCompatibilityRecord(repoDir) }
    if (verified) {
      if (dryRun) {
        const manifest = readManifest()
        const exists = compatibilityRecord.record.verifiedDshVersions.some((entry) => entry.version === dshVersion && entry.pluginVersion === manifest.version)
        compatibilityRecord = { changed: !exists, record: compatibilityRecord.record }
      } else {
        compatibilityRecord = await recordVerifiedDshVersion(repoDir, { dshVersion, dshCommit: options.dshCommit })
      }
    }
    return {
      status: 'compatible', dshVersion, compatibility,
      compatibilityRecordChanged: compatibilityRecord.changed === true,
      compatibilityRecord: compatibilityRecord.record,
    }
  }

  let rangeWidened = false
  if (!compatibility.rangeOk) {
    const widened = computeWidenedRange(compatibility.range, dshVersion)
    const manifest = readManifest()
    manifest.engines = { ...(manifest.engines ?? {}), dsh: widened }
    await writeManifest(manifest)
    rangeWidened = true
    log(`widened engines.dsh from ${compatibility.range} to ${widened}`)
    compatibility = evaluateCompatibility({ pluginDir: repoDir, dshVersion, dshBin })
  }

  let aiSummary = ''
  let modelUsed = null
  const hasEndpoint = typeof (process.env.AI_API_URL || process.env.MODELS_API_URL) === 'string' && (process.env.AI_API_URL || process.env.MODELS_API_URL) !== ''
  const aiAllowed = options.aiEnabled !== false && typeof options.token === 'string' && options.token !== '' && (options.aiEndpoint !== undefined || hasEndpoint)
  let aiSkippedReason = null
  if (options.aiEnabled !== false && !aiAllowed) {
    aiSkippedReason = typeof options.token !== 'string' || options.token === ''
      ? 'AI API key is not configured'
      : 'AI_API_URL is not configured'
  }
  let attempts = 0
  while (!compatibility.ok && aiAllowed && attempts < 2) {
    attempts += 1
    const prompt = buildPrompt({
      repoDir, dshVersion, failure: compatibility, attempt: attempts,
      previousError: compatibility.smoke ? JSON.stringify(compatibility.smoke).slice(0, 4000) : '',
      filesToInclude: selectContextFiles(repoDir),
    })
    let reply
    try {
      reply = await requestModel({ prompt })
    } catch (error) {
      log(`model request failed on attempt ${attempts}: ${error instanceof Error ? error.message : String(error)}`)
      break
    }
    modelUsed = reply.model ?? modelUsed
    aiSummary = reply.summary || aiSummary
    const applyErrors = await applyModelFiles({ repoDir, files: reply.files, snapshot })
    if (applyErrors.length > 0) {
      log(`model output rejected: ${applyErrors.join('; ')}`)
      await restoreSnapshot(repoDir, snapshot)
      continue
    }
    const staticErrors = runStaticChecks(repoDir)
    if (staticErrors.length > 0) {
      log(`static checks failed after model edit: ${staticErrors.join(' | ')}`)
      await restoreSnapshot(repoDir, snapshot)
      continue
    }
    compatibility = evaluateCompatibility({ pluginDir: repoDir, dshVersion, dshBin })
    if (compatibility.ok) break
    log(`runtime still rejects plugin after attempt ${attempts}`)
    await restoreSnapshot(repoDir, snapshot)
  }

  if (!compatibility.ok) {
    if (attempts > 0 || rangeWidened) await restore()
    return { status: 'failed', dshVersion, compatibility, attempts, aiSummary, modelUsed, aiSkippedReason }
  }

  // Re-evaluate the range after any AI edits; keep it covering the target.
  let manifest = readManifest()
  if (!satisfiesRange(dshVersion, manifest.engines?.dsh ?? '')) {
    manifest.engines = { ...(manifest.engines ?? {}), dsh: computeWidenedRange(manifest.engines?.dsh ?? '', dshVersion) }
  }
  // AI edits must not change the identity/version; pin to the original manifest.
  const oldVersion = originalManifest.version
  const newVersion = computeNextVersion(oldVersion, dshVersion)
  if (dryRun) {
    await restore()
    return { status: 'dry-run', dshVersion, oldVersion, newVersion, aiSummary, modelUsed, compatibility, rangeWidened, attempts }
  }
  manifest.version = newVersion
  await writeManifest(manifest)
  const indexPath = join(repoDir, 'index.js')
  if (existsSync(indexPath)) {
    const source = readFileSync(indexPath, 'utf8')
    const updated = source.replace(/const USER_AGENT = 'dsh-intel-updater\/[^']*'/, `const USER_AGENT = 'dsh-intel-updater/${newVersion}'`)
    if (updated !== source) await writeFile(indexPath, updated)
  }
  const checks = runStaticChecks(repoDir)
  if (checks.length > 0) {
    await restore()
    return { status: 'failed', dshVersion, compatibility, attempts, aiSummary, modelUsed, postCheckErrors: checks }
  }
  const compatibilityRecord = await recordVerifiedDshVersion(repoDir, { dshVersion, dshCommit: options.dshCommit })
  const notesPath = options.notesPath ?? join(tmpdir(), `dsh-compat-release-${newVersion}.md`)
  const notes = releaseNotes({ oldVersion, newVersion, dshVersion, range: manifest.engines?.dsh, aiSummary, modelUsed, attempts })
  await writeFile(notesPath, notes)
  return {
    status: 'updated', dshVersion, oldVersion, newVersion,
    aiSummary, modelUsed, attempts, compatibility, notesPath, rangeWidened,
    compatibilityRecordChanged: compatibilityRecord.changed === true,
    compatibilityRecord,
    changelog: aiSummary || 'Updated DSH compatibility range.',
  }
}

export function releaseNotes({ oldVersion, newVersion, dshVersion, range, aiSummary, modelUsed, attempts }) {
  const lines = [
    `## DSH Intel Mac updater v${newVersion}`,
    '',
    `- DSH target version: \`${dshVersion}\``,
    `- Plugin version: \`${oldVersion}\` → \`${newVersion}\``,
    `- Supported DSH range: \`${range}\``,
  ]
  if (attempts > 0) {
    lines.push('', '### Automated compatibility fix', '', aiSummary || 'Updated plugin code for the new DSH runtime.')
    if (modelUsed) lines.push('', `Fix proposed with an AI model (\`${modelUsed}\`) and validated with DSH's schema smoke check.`)
  } else {
    lines.push('', '### Compatibility', '', 'Widened the DSH version range after validating the plugin against the new runtime.')
  }
  lines.push('', '### Install / update', '', 'Update from the plugin settings in DSH, or run **Check plugin updates** in Plugins → DSH Intel Mac updater → Settings. Auto-update is opt-in.', '')
  return `${lines.join('\n')}\n`
}

function parseArgs(argv) {
  const args = {}
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const next = argv[index + 1]
    if (next === undefined || next.startsWith('--')) { args[key] = true } else { args[key] = next; index += 1 }
  }
  return args
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2))
  const dshVersion = args['dsh-version']
  if (typeof dshVersion !== 'string' || dshVersion === '') {
    process.stderr.write('usage: node scripts/compat-agent.mjs --dsh-version <version> [--dsh-bin <path>] [--model <id>] [--notes <path>]\n')
    process.exit(2)
  }
  if (args['record-only'] === true) {
    const repoDir = typeof args.repo === 'string' && args.repo !== '' ? args.repo : process.cwd()
    try {
      const result = await recordVerifiedDshVersion(repoDir, {
        dshVersion,
        dshCommit: typeof args['dsh-commit'] === 'string' ? args['dsh-commit'] : undefined,
      })
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
      process.exitCode = 0
    } catch (error) {
      process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`)
      process.exitCode = 1
    }
    process.exit()
  }
  const token = process.env.AI_API_KEY || process.env.OPENAI_API_KEY || process.env.MODELS_API_KEY || ''
  const resultPath = process.env.AGENT_RESULT_PATH || process.env.RESULT_PATH || ''
  const run = runCompatAgent({
    repoDir: typeof args.repo === 'string' && args.repo !== '' ? args.repo : process.cwd(),
    dshVersion,
    dshCommit: typeof args['dsh-commit'] === 'string' ? args['dsh-commit'] : undefined,
    dshBin: typeof args['dsh-bin'] === 'string' ? args['dsh-bin'] : undefined,
    model: typeof args.model === 'string' ? args.model : undefined,
    dryRun: args['dry-run'] === true,
    notesPath: typeof args.notes === 'string' ? args.notes : undefined,
    token,
    aiEnabled: token !== '' && args['no-ai'] !== true,
    log: (line) => process.stdout.write(`[compat-agent] ${line}\n`),
  })
  try {
    const result = await run
    if (resultPath !== '') await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`)
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    process.exitCode = result.status === 'compatible' || result.status === 'updated' || result.status === 'dry-run' ? 0 : 1
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}
