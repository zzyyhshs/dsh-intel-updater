#!/usr/bin/env node
/**
 * Probe GitHub Models from GitHub Actions using the workflow's GITHUB_TOKEN
 * (requires `models: read` permission). Prints HTTP status and a short response
 * snippet; exits nonzero when the API is unreachable or rejects the token.
 *
 * Usage: node scripts/probe-models.mjs [--model openai/gpt-4o-mini]
 * Env: GITHUB_TOKEN
 */

const args = process.argv.slice(2)
let model = 'openai/gpt-4o-mini'
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--model' && args[index + 1]) { model = args[index + 1]; index += 1 }
}

const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || ''
if (token === '') {
  console.error('GITHUB_TOKEN is required')
  process.exit(2)
}

const url = process.env.MODELS_API_URL || 'https://models.github.ai/inference/chat/completions'
console.log(`calling ${url} model=${model} with provided token (len=${token.length})`)

const response = await fetch(url, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
  body: JSON.stringify({
    model,
    temperature: 0.1,
    messages: [
      { role: 'system', content: 'Reply with the single word OK and nothing else.' },
      { role: 'user', content: 'Reply OK' },
    ],
  }),
})
const text = await response.text()
console.log(`HTTP ${response.status} content-type=${response.headers.get('content-type')}`)
console.log(text.slice(0, 1200))
if (!response.ok) process.exit(1)
let parsed
try { parsed = JSON.parse(text) } catch { console.error('response is not JSON'); process.exit(1) }
const content = parsed?.choices?.[0]?.message?.content
console.log(`parsed_model=${parsed?.model ?? ''} content=${JSON.stringify(content ?? null)}`)
process.exit(typeof content === 'string' && content.trim() !== '' ? 0 : 1)
