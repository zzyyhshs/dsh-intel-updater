#!/usr/bin/env node
/**
 * DSH Intel Mac updater — DSH version compatibility checks.
 *
 * Pure helpers (SemVer range evaluation) plus a real-runtime smoke check that
 * runs DSH's own `--dump-config-schema` against the plugin installed by link in
 * a temporary profile. Dependency-free (Node >= 24 built-ins only).
 */

import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

/** Minimal SemVer parser; matches lib.js parseVersion. */
export function parseVersion(value) {
  if (typeof value !== 'string') return null
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value.trim())
  if (!match) return null
  return {
    major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]),
    prerelease: match[4] === undefined ? [] : match[4].split('.'),
  }
}

function compareIdentifiers(a, b) {
  const aNumeric = /^\d+$/.test(a)
  const bNumeric = /^\d+$/.test(b)
  if (aNumeric && bNumeric) return Number(a) - Number(b)
  if (aNumeric) return -1
  if (bNumeric) return 1
  return a < b ? -1 : a > b ? 1 : 0
}

/** Compare SemVer strings. */
export function compareVersions(a, b) {
  const left = parseVersion(a)
  const right = parseVersion(b)
  if (left === null || right === null) throw new Error(`Invalid version: ${a} vs ${b}`)
  for (const field of ['major', 'minor', 'patch']) {
    if (left[field] !== right[field]) return left[field] - right[field]
  }
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0
  if (left.prerelease.length === 0) return 1
  if (right.prerelease.length === 0) return -1
  const length = Math.min(left.prerelease.length, right.prerelease.length)
  for (let index = 0; index < length; index += 1) {
    const comparison = compareIdentifiers(left.prerelease[index], right.prerelease[index])
    if (comparison !== 0) return comparison
  }
  return left.prerelease.length - right.prerelease.length
}

export function isPrerelease(value) {
  const parsed = parseVersion(value)
  return parsed !== null && parsed.prerelease.length > 0
}

function matchComparator(version, comparator) {
  const match = /^(>=|>|<=|<|=)?\s*(.+)$/.exec(comparator)
  if (match === null) return false
  const operator = match[1] ?? '='
  const other = match[2].trim()
  if (parseVersion(other) === null) return false
  const cmp = compareVersions(version, other)
  switch (operator) {
    case '>=': return cmp >= 0
    case '>': return cmp > 0
    case '<=': return cmp <= 0
    case '<': return cmp < 0
    case '=': return cmp === 0
    default: return false
  }
}

/**
 * Evaluate the SemVer range forms this plugin publishes: caret (`^x.y.z-pr`),
 * whitespace-joined comparators (`>=a <b`), or an exact version. Prerelease
 * identifiers participate in ordering like DSH's `includePrerelease: true`.
 */
export function satisfiesRange(version, range) {
  if (parseVersion(version) === null || typeof range !== 'string') return false
  const text = range.trim()
  if (text === '') return false
  return text.split('||').some((alternative) => {
    const clause = alternative.trim()
    if (clause === '') return false
    try {
      if (clause.startsWith('^')) {
        const base = parseVersion(clause.slice(1))
        if (base === null) return false
        if (compareVersions(version, clause.slice(1)) < 0) return false
        const target = parseVersion(version)
        if (base.major > 0) return target.major === base.major
        if (base.minor > 0) return target.major === base.major && target.minor === base.minor
        return target.major === base.major && target.minor === base.minor && target.patch === base.patch
      }
      const parts = clause.split(/\s+/).filter(Boolean)
      return parts.every((part) => matchComparator(version, part))
    } catch {
      return false
    }
  })
}

/**
 * Real-runtime smoke check: install the plugin by link into a temporary DSH
 * profile and run `dsh --profile compat --dump-config-schema`. The plugin's
 * module executes and its Config schema must be collected with status
 * `schema`; no DSH bundle-skip diagnostic may mention the plugin.
 *
 * @param {{ dshBin: string, pluginDir: string, dshVersion: string, profileName?: string }} options
 */
export function smokeCheckWithDsh(options) {
  const { dshBin, dshVersion } = options
  const pluginDir = resolve(options.pluginDir)
  const profileName = options.profileName ?? 'compat'
  const root = mkdtempSync(join(tmpdir(), 'dsh-compat-'))
  try {
    const home = join(root, 'home')
    const profileDir = join(home, 'profiles', profileName)
    mkdirSync(join(profileDir, 'node_modules', '@local'), { recursive: true })
    const linkTarget = join(profileDir, 'node_modules', '@local', 'dsh-intel-updater')
    symlinkSync(pluginDir, linkTarget, 'dir')
    const manifest = {
      name: `dsh-profile-${profileName}`,
      private: true,
      dependencies: { '@local/dsh-intel-updater': `link:${pluginDir}` },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@local/dsh-intel-updater'] } },
    }
    writeFileSync(join(profileDir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
    const result = spawnSync(process.execPath, [dshBin, '--profile', profileName, '--dump-config-schema'], {
      cwd: dirname(dshBin),
      env: { ...process.env, DSH_HOME: home },
      encoding: 'utf8',
      timeout: 180_000,
    })
    let dump = null
    try { dump = JSON.parse(result.stdout) } catch { dump = null }
    const entries = dump?.['x-cordis']?.entries ?? []
    const ours = entries.find((entry) => entry?.name === '@local/dsh-intel-updater' || entry?.id === 'dsh-intel-updater')
    const diagnostics = dump?.['x-cordis']?.diagnostics ?? []
    const pluginErrors = diagnostics.filter((d) => {
      if (d?.level !== 'error') return false
      return /dsh-intel-updater|intel-updater/i.test(`${d?.path ?? ''} ${d?.message ?? ''}`)
    })
    const skipped = Array.from(String(result.stderr ?? '').matchAll(/skipping profile bundle [^\n]*dsh-intel-updater[^\n]*: (.*)/g)).map((m) => m[1])
    return {
      ok: ours?.status === 'schema' && pluginErrors.length === 0 && skipped.length === 0,
      dshVersion,
      exitCode: result.status,
      entry: ours ?? null,
      skipped,
      pluginErrors,
      diagnostics,
      stderrTail: String(result.stderr ?? '').split('\n').filter(Boolean).slice(-10),
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/**
 * Evaluate compatibility of the plugin in `pluginDir` with one DSH version.
 * `dshBin` is optional; when present and the range allows it, a runtime smoke
 * check also runs.
 */
export function evaluateCompatibility({ pluginDir, dshVersion, dshBin }) {
  const manifest = JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf8'))
  const range = manifest?.engines?.dsh
  if (typeof range !== 'string') throw new Error('package.json engines.dsh is missing')
  if (parseVersion(dshVersion) === null) throw new Error(`Invalid DSH version: ${dshVersion}`)
  const rangeOk = satisfiesRange(dshVersion, range)
  let smoke = null
  if (rangeOk && typeof dshBin === 'string' && dshBin !== '') {
    smoke = smokeCheckWithDsh({ dshBin, pluginDir, dshVersion })
  }
  const ok = rangeOk && (smoke === null || smoke.ok === true)
  return { ok, range, currentVersion: manifest.version, dshVersion, rangeOk, smoke }
}

/** CLI entry: `node scripts/compat-check.mjs <range|judge>`. */
export function main(argv) {
  const command = argv[0] ?? 'range'
  const pluginDir = process.env.COMPAT_PLUGIN_DIR || process.cwd()
  if (command === 'range') {
    const manifest = JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf8'))
    process.stdout.write(`${JSON.stringify({ range: manifest?.engines?.dsh, currentVersion: manifest?.version })}\n`)
    return 0
  }
  if (command === 'judge') {
    const input = JSON.parse(readFileSync(0, 'utf8'))
    const result = evaluateCompatibility({ pluginDir, dshVersion: input.dshVersion, dshBin: input.dshBin })
    process.stdout.write(`${JSON.stringify(result)}\n`)
    return result.ok ? 0 : 1
  }
  throw new Error(`Unknown command: ${command}`)
}

if (process.argv[1]?.endsWith('compat-check.mjs')) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`)
    process.exitCode = 2
  }
}
