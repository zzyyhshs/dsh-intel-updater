#!/usr/bin/env node
/**
 * Probe an OpenAI-compatible chat completions endpoint from GitHub Actions.
 * Verifies AI_API_URL + AI_API_KEY (or AI_MODEL) actually work: prints HTTP
 * status, response model/content, and exits nonzero unless a message content
 * string is returned.
 *
 * Env: AI_API_URL, AI_API_KEY (or OPENAI_API_KEY), AI_MODEL (optional)
 * Usage: node scripts/probe-ai.mjs [--model name]
 */

const args = process.argv.slice(2)
let model = process.env.AI_MODEL || process.env.MODELS_MODEL || 'gpt-4o-mini'
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--model' && args[index + 1]) { model = args[index + 1]; index += 1 }
}
const url = process.env.AI_API_URL || process.env.MODELS_API_URL || ''
const token = process.env.AI_API_KEY || process.env.OPENAI_API_KEY || process.env.MODELS_API_KEY || ''
if (url === '') { console.error('AI_API_URL is not configured'); process.exit(2) }
if (token === '') { console.error('AI_API_KEY is not configured'); process.exit(2) }
if (token === 'REPLACE_WITH_YOUR_API_KEY') { console.error('AI_API_KEY is still the placeholder value'); process.exit(2) }
console.log(`calling ${url} model=${model} keyLen=${token.length}`)
const response = await fetch(url, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
  body: JSON.stringify({
    model,
    temperature: 0,
    messages: [
      { role: 'system', content: 'Reply with the single word OK and nothing else.' },
      { role: 'user', content: 'Reply OK' },
    ],
  }),
})
const text = await response.text()
console.log(`HTTP ${response.status} content-type=${response.headers.get('content-type')}`)
console.log(text.slice(0, 2000))
if (!response.ok) process.exit(1)
let parsed
try { parsed = JSON.parse(text) } catch { console.error('response is not JSON'); process.exit(1) }
const content = parsed?.choices?.[0]?.message?.content
console.log(`response_model=${parsed?.model ?? ''} content=${JSON.stringify(content ?? null)}`)
process.exit(typeof content === 'string' && content.trim() !== '' ? 0 : 1)
