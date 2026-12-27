import {pathToFileURL} from 'node:url'
import {capture, formatOf} from './protocol.js'

export {capture}

export async function probe(url, model, prompt) {
  const target = new URL(url)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
  if (target.username || target.password) throw Error('Credentials in URLs are unsupported')
  if (target.protocol !== 'https:' && !(local && target.protocol === 'http:')) {
    throw Error('Remote endpoints require HTTPS')
  }

  const headers = {'Content-Type':'application/json'}
  const messages = /\/v1\/messages\/?$/.test(target.pathname)
  if (messages) {
    headers['anthropic-version'] = '2026-10-21'
    if (!local && process.env.STREAMPRINT_MESSAGES_KEY) headers['x-api-key'] = process.env.STREAMPRINT_MESSAGES_KEY
  } else if (!local && process.env.STREAMPRINT_KEY) {
    headers.Authorization = 'Bearer ' + process.env.STREAMPRINT_KEY
  }
  const responses = /\/responses\/?$/.test(target.pathname)
  let input
  if (responses) input = {input:prompt, store:false}
  else if (/\/api\/generate\/?$/.test(target.pathname)) input = {prompt}
  else input = {messages:[{role:'user',content:prompt}]}
  if (messages) input.max_tokens = 1024
  const body = JSON.stringify({model, stream:true, ...input})
  const start = performance.now()
  const res = await fetch(target, {
    method:'POST', headers, body, redirect:'error', signal:AbortSignal.timeout(120000)
  })
  let format
  try {
    if (!res.ok) throw Error('HTTP ' + res.status)
    format = formatOf(res.headers.get('content-type'))
    if (responses || messages) {
      if (format !== 'sse') throw Error(messages ? 'Expected SSE for Messages' : 'Expected SSE for Responses')
      format = messages ? 'messages' : 'responses'
    }
  } catch (error) {
    await res.body?.cancel().catch(() => {})
    throw error
  }
  return capture(res.body, format, start)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [url, model] = process.argv.slice(2)
    if (!url || !model) throw Error('Usage: node probe.js URL MODEL')
    const prompt = process.env.STREAMPRINT_PROMPT || 'Describe rain in one paragraph.'
    console.log(JSON.stringify(await probe(url, model, prompt)))
  } catch (error) {
    // Fetch/URL errors may include input or header values.
    console.error(error instanceof TypeError ? 'Invalid endpoint, request or stream' : error.message)
    process.exitCode = 1
  }
}
