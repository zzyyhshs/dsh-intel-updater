/** Pure helpers for the DSH Intel updater. No DSH or npm dependencies. */

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/
const DMG_RE = /^deepseek-harness-(.+?)-mac-x64(?:-[^/]*)?\.dmg$/

/**
 * Parse a SemVer string, preserving a prerelease identifier list when present.
 * @param {unknown} value candidate version
 * @returns {{major:number,minor:number,patch:number,prerelease:string[]}|null}
 */
export function parseVersion(value) {
  if (typeof value !== 'string') return null
  const match = SEMVER_RE.exec(value.trim())
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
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

/**
 * Compare two SemVer strings. Returns a negative number when `a < b`, zero when equal, and a positive number when `a > b`.
 * @param {string} a left version
 * @param {string} b right version
 * @returns {number}
 */
export function compareVersions(a, b) {
  const left = parseVersion(a)
  const right = parseVersion(b)
  if (left === null || right === null) throw new Error(`Invalid version comparison: ${String(a)} vs ${String(b)}`)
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

/**
 * Whether a candidate version is strictly newer than the installed version.
 * @param {string} candidate candidate version
 * @param {string} current installed version
 * @returns {boolean}
 */
export function isNewerVersion(candidate, current) {
  try {
    return compareVersions(candidate, current) > 0
  } catch {
    return false
  }
}

/**
 * Whether a version carries a SemVer prerelease suffix such as alpha, beta, or rc.
 * @param {unknown} value candidate version
 * @returns {boolean}
 */
export function isPrereleaseVersion(value) {
  const parsed = parseVersion(value)
  return parsed !== null && parsed.prerelease.length > 0
}

function satisfiesComparator(version, comparator) {
  const match = /^(>=|>|<=|<|=)?\s*(.+)$/.exec(comparator)
  if (match === null) return false
  const operator = match[1] ?? '='
  const other = match[2].trim()
  if (parseVersion(other) === null) return false
  const comparison = compareVersions(version, other)
  switch (operator) {
    case '>=': return comparison >= 0
    case '>': return comparison > 0
    case '<=': return comparison <= 0
    case '<': return comparison < 0
    case '=': return comparison === 0
    default: return false
  }
}

/**
 * Check whether a DSH runtime version satisfies a plugin `engines.dsh` range.
 * Supports caret ranges, whitespace-joined comparators, exact versions and
 * `||` alternatives. Prereleases participate in ordering, matching DSH's
 * `semver.satisfies(..., { includePrerelease: true })`.
 * @param {unknown} version DSH runtime version
 * @param {unknown} range engine range from package.json
 * @returns {boolean}
 */
export function satisfiesRange(version, range) {
  if (typeof version !== 'string' || typeof range !== 'string') return false
  if (parseVersion(version) === null) return false
  const text = range.trim()
  if (text === '') return false
  return text.split('||').some((alternative) => {
    const clause = alternative.trim()
    if (clause === '') return false
    try {
      if (clause.startsWith('^')) {
        const baseText = clause.slice(1)
        const base = parseVersion(baseText)
        if (base === null) return false
        if (compareVersions(version, baseText) < 0) return false
        const target = parseVersion(version)
        if (base.major > 0) return target.major === base.major
        if (base.minor > 0) return target.major === base.major && target.minor === base.minor
        return target.major === base.major && target.minor === base.minor && target.patch === base.patch
      }
      const tokens = clause.split(/\s+/).filter(Boolean)
      return tokens.every((token) => satisfiesComparator(version, token))
    } catch {
      return false
    }
  })
}

/**
 * Parse shasum/sha256sum output into a filename-to-hash map.
 * @param {unknown} text checksum file contents
 * @returns {Map<string, string>}
 */
export function parseChecksums(text) {
  const result = new Map()
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line === '') continue
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line)
    if (match === null) continue
    result.set(match[2].replace(/^\.\//, ''), match[1].toLowerCase())
  }
  return result
}

/**
 * Pick the Intel x64 DMG and its two companion assets from one GitHub release.
 * @param {any} release GitHub release object
 * @returns {{release:any,version:string,tag:string,dmg:any,sums:any,source:any}|null}
 */
export function candidateFromRelease(release) {
  if (release === null || typeof release !== 'object' || release.draft === true) return null
  const assets = Array.isArray(release.assets) ? release.assets : []
  let dmg
  let version
  for (const asset of assets) {
    if (asset === null || typeof asset !== 'object' || typeof asset.name !== 'string') continue
    const match = DMG_RE.exec(asset.name)
    if (match === null) continue
    if (parseVersion(match[1]) === null) continue
    dmg = asset
    version = match[1]
    break
  }
  if (dmg === undefined) return null
  const sums = assets.find((asset) => asset !== null && typeof asset === 'object' && asset.name === 'SHA256SUMS.txt')
  const source = assets.find((asset) => asset !== null && typeof asset === 'object' && asset.name === 'source.json')
  if (sums === undefined || source === undefined) return null
  if (typeof dmg.browser_download_url !== 'string' || typeof sums.browser_download_url !== 'string' || typeof source.browser_download_url !== 'string') return null
  return {
    release,
    version,
    tag: typeof release.tag_name === 'string' ? release.tag_name : '',
    dmg,
    sums,
    source,
  }
}

/**
 * Validate the source identity downloaded from a release.
 * @param {any} source parsed source.json
 * @param {string} expectedVersion version parsed from the DMG asset name
 * @returns {{version:string,commit:string,signed:boolean}|null}
 */
export function sourceForIntelDmg(source, expectedVersion) {
  if (source === null || typeof source !== 'object') return null
  if (source.platform !== 'darwin' || source.arch !== 'x64') return null
  if (source.version !== expectedVersion) return null
  if (typeof source.commit !== 'string' || source.commit === '') return null
  if (typeof source.signed !== 'boolean') return null
  return { version: source.version, commit: source.commit, signed: source.signed }
}

/**
 * Pick a publishable plugin release from one GitHub release object.
 * Stable releases only: drafts, GitHub prereleases, and SemVer prerelease tags are skipped.
 * The release tag is expected to be the plugin version with an optional leading `v`.
 * @param {any} release GitHub release object
 * @returns {{release:any,version:string,tag:string,tarballUrl:string}|null}
 */
export function pluginReleaseCandidate(release) {
  if (release === null || typeof release !== 'object' || release.draft === true) return null
  if (release.prerelease === true) return null
  if (typeof release.tag_name !== 'string') return null
  const tag = release.tag_name.trim()
  if (tag === '') return null
  const version = tag.replace(/^v/i, '')
  if (parseVersion(version) === null || isPrereleaseVersion(version)) return null
  const tarballUrl = typeof release.tarball_url === 'string'
    ? release.tarball_url
    : `https://github.com/${typeof release.repository_full_name === 'string' ? release.repository_full_name : ''}/archive/refs/tags/${encodeURIComponent(tag)}.tar.gz`
  if (typeof tarballUrl !== 'string' || !/^https:\/\//i.test(tarballUrl)) return null
  return { release, version, tag, tarballUrl }
}

/**
 * Find the newest plugin release candidate by SemVer.
 * @param {unknown} releases GitHub release list
 * @returns {{release:any,version:string,tag:string,tarballUrl:string}|null}
 */
export function latestPluginRelease(releases) {
  if (!Array.isArray(releases)) return null
  const candidates = releases
    .map((release) => pluginReleaseCandidate(release))
    .filter((candidate) => candidate !== null)
    .sort((left, right) => {
      const versionOrder = compareVersions(right.version, left.version)
      if (versionOrder !== 0) return versionOrder
      return (Date.parse(right.release.published_at ?? '') || 0) - (Date.parse(left.release.published_at ?? '') || 0)
    })
  return candidates[0] ?? null
}
