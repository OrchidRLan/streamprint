import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {capture, formatOf} from './protocol.js'
import {saveTrace} from './save-trace.js'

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
  // Scope each optional credential independently before any network I/O.
  const key = messages ? 'STREAMPRINT_MESSAGES_KEY' : 'STREAMPRINT_KEY'
  const scope = messages ? 'STREAMPRINT_MESSAGES_ORIGIN' : 'STREAMPRINT_ORIGIN'
  if (!local && process.env[key] && process.env[scope] !== target.origin)
    throw Error('Set '+scope+' to the exact trusted HTTPS origin before using '+key)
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

const help = `Usage: node probe.js URL MODEL [--out FILE]

Capture text arrival times and code point counts as JSON on stdout.
Use --out FILE to save a new file in an existing directory instead.
Existing files are never replaced. The filesystem must support hard links.

Remote endpoints receive the prompt and may charge for the request.
Set STREAMPRINT_PROMPT to override the default rain prompt.`

function options(args) {
  try {
    const {positionals,values} = parseArgs({args,allowPositionals:true,
      options:{out:{type:'string',multiple:true}}})
    const [url,model] = positionals
    if (positionals.length!==2 || !url.trim() || !model.trim()) throw Error()
    const file = values.out?.[0]
    if (values.out && (values.out.length!==1 || !file.trim() || file==='-' || /[\\/]$/.test(file)))
      throw Error()
    return {url,model,file}
  } catch {
    // parseArgs errors can echo an unrecognized flag or its value.
    throw Error('Invalid arguments. Run node probe.js --help.')
  }
}

async function main(args) {
  if (args.length===1 && args[0]==='--help') return console.log(help)
  const {url,model,file} = options(args)
  const prompt = process.env.STREAMPRINT_PROMPT || 'Describe rain in one paragraph.'
  const collect = () => probe(url,model,prompt)
  if (file) await saveTrace(file,collect)
  else console.log(JSON.stringify(await collect()))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main(process.argv.slice(2))
  } catch (error) {
    // Fetch/URL errors may include input or header values.
    console.error(error instanceof TypeError ? 'Invalid endpoint, request or stream' : error.message)
    process.exitCode = 1
  }
}
