#!/usr/bin/env node
/**
 * Resolve the newest DSH Intel Mac release from the configured repository.
 * Expected asset: source.json with { version, commit }. The returned version is
 * what the compatibility check and cloud agent target.
 *
 * Usage: node scripts/latest-dsh.mjs [--repo owner/name] [--version-from-stdin]
 * Env: GITHUB_TOKEN for authenticated GitHub API calls (optional for public repos).
 * Output: JSON { ok, dshVersion, dshCommit, releaseTag, publishedAt, repository, reason? }.
 */

import { readFileSync } from 'node:fs'
import { compareVersions } from './compat-check.mjs'

export function parseArgs(argv) {
  const args = {}
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (!token.startsWith('--')) continue
    const next = argv[index + 1]
    if (next === undefined || next.startsWith('--')) { args[token.slice(2)] = true } else { args[token.slice(2)] = next; index += 1 }
  }
  return args
}

async function fetchWithTokenFallback(url, token, fetchImpl, init) {
  const response = await fetchImpl(url, { ...init, headers: { ...init.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } })
  if ((response.status === 404 || response.status === 403) && token) {
    return fetchImpl(url, { ...init, headers: { ...init.headers } })
  }
  return response
}

async function githubJson(url, token, fetchImpl = fetch) {
  const response = await fetchWithTokenFallback(url, token, fetchImpl, {
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dsh-intel-updater-compat' },
  })
  if (response.status === 403 || response.status === 429) {
    const text = await response.text().catch(() => '')
    if (/rate limit/i.test(text)) {
      throw new Error(`GitHub API rate limit reached while reading ${url}`)
    }
  }
  if (!response.ok) throw new Error(`GitHub API HTTP ${response.status} for ${url}`)
  return response.json()
}

async function githubAssetJson(url, token, fetchImpl = fetch) {
  const response = await fetchWithTokenFallback(url, token, fetchImpl, {
    redirect: 'follow',
    headers: { Accept: 'application/octet-stream', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dsh-intel-updater-compat' },
  })
  if (!response.ok) throw new Error(`GitHub asset HTTP ${response.status} for ${url}`)
  return response.json()
}

export async function resolveLatestDsh({ repository = 'zzyyhshs/deepseek-harness', token = process.env.DSH_RELEASE_TOKEN || '', fetchImpl = fetch, releaseApiBase, includePrerelease = process.env.DSH_INCLUDE_PRERELEASE === '1' } = {}) {
  const base = releaseApiBase || `https://api.github.com/repos/${repository}`
  const releases = await githubJson(`${base}/releases?per_page=10`, token, fetchImpl)
  if (!Array.isArray(releases)) throw new Error('GitHub release response is not a list')
  const candidates = []
  for (const release of releases) {
    if (release === null || typeof release !== 'object' || release.draft === true) continue
    if (!includePrerelease && release.prerelease === true) continue
    const tag = typeof release.tag_name === 'string' ? release.tag_name : ''
    if (!/^intel-/.test(tag)) continue
    const sourceAsset = Array.isArray(release.assets)
      ? release.assets.find((asset) => asset?.name === 'source.json')
      : undefined
    if (sourceAsset === undefined) continue
    const url = sourceAsset.browser_download_url || sourceAsset.url || `${base}/releases/download/${encodeURIComponent(tag)}/source.json`
    try {
      const source = await githubAssetJson(url, token, fetchImpl)
      if (typeof source?.version !== 'string' || !/^\d+\.\d+\.\d+/.test(source.version)) continue
      candidates.push({
        dshVersion: source.version,
        dshCommit: typeof source.commit === 'string' ? source.commit : null,
        releaseTag: tag,
        publishedAt: release.published_at ?? null,
        repository,
      })
    } catch {
      // A single unreadable source.json does not stop older releases from being considered.
    }
  }
  if (candidates.length === 0) return { ok: false, reason: `No Intel release with source.json was found in ${repository}`, repository }
  candidates.sort((a, b) => compareVersions(b.dshVersion, a.dshVersion))
  return { ok: true, ...candidates[0] }
}

if (process.argv[1]?.endsWith('latest-dsh.mjs')) {
  const args = parseArgs(process.argv.slice(2))
  const repository = typeof args.repo === 'string' ? args.repo : 'zzyyhshs/deepseek-harness'
  const stdinVersion = args['version-from-stdin'] === true ? readFileSync(0, 'utf8').trim() : ''
  try {
    const result = stdinVersion !== ''
      ? { ok: true, dshVersion: stdinVersion, dshCommit: null, releaseTag: null, publishedAt: null, repository }
      : await resolveLatestDsh({ repository, token: process.env.DSH_RELEASE_TOKEN || '' })
    process.stdout.write(`${JSON.stringify(result)}\n`)
    process.exitCode = result.ok ? 0 : 1
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ ok: false, repository, reason: error instanceof Error ? error.message : String(error) })}\n`)
    process.exitCode = 1
  }
}
