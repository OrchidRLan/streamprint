// Controlled holds on the same synthetic SSE stream. Only the fixed HTML,
// scripts and synthetic endpoints are served.
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {readFile, mkdir, mkdtemp, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import metrics from '../shared/metrics.js'
import {createWriteRecorder} from '../server-writes.js'
import {compareStreams} from './loopback-print.js'
import {stageNames,compareStages} from './stage-print.js'
import {emitMessages} from './messages-fixture.js'
import {emitResponses} from './responses-fixture.js'

const text = 'Rain falls on the river. A tram hums across. 🚋 雨'
const frames = Array.from(text)
const usage = `Usage: node tools/loopback.js [--responses | --messages | --ai-sdk] [--stages] [--check]
Default: synthetic Chat Completions over loopback HTTP.
--stages adds a delayed reader and records server writes.
--check verifies the experiment without saving recordings.`
const args = process.argv.slice(2)
const flags = new Set(args)
const protocols = ['--responses','--messages','--ai-sdk']
const allowed = [...protocols,'--stages','--check']
if (args.length === 1 && flags.has('--help')) {
  console.log(usage)
  process.exit(0)
}
const useSDK = flags.has('--ai-sdk')
const messages = flags.has('--messages')
const responses = flags.has('--responses')
const stages = flags.has('--stages')
const check = flags.has('--check')
// Fail before importing optional packages, starting a server or writing
// recordings. Never fall back to Chat when a protocol name is misspelled.
if (flags.size !== args.length || args.some(arg=>!allowed.includes(arg)) ||
    protocols.filter(name=>flags.has(name)).length > 1) {
  console.error(usage)
  process.exit(2)
}
const format = messages ? 'messages' : responses ? 'responses' : 'sse'
const {chromium} = await import('playwright')
const sdk = useSDK ? await import('./ai-sdk/mock.js') : null
if (sdk && check) await import('./ai-sdk/check-finish.js')
const hold = 12, release = 36, interval = 32
const cases = stages ? stageNames : ['steady','server','ui']
const endpoints = stages ? stageNames : ['steady','server']
const writers = new Map()
const scripts = new Map()
for (const name of ['protocol.js','recorder.js']) {
  scripts.set('/'+name, await readFile(new URL('../'+name,import.meta.url)))
}

async function* schedule(res, buffered) {
  let pending = []
  for (let i=0; i<frames.length; i++) {
    await delay(interval)
    if (res.destroyed) return
    pending.push(frames[i])
    if (buffered && i >= hold && i < release) continue
    yield pending
    pending = []
  }
}

async function emit(res, buffered, writer) {
  const groups = schedule(res,buffered)
  if (sdk) return sdk.emitUIMessage(res,groups,{writer})
  if (messages) return emitMessages(res,groups,{writer})
  if (responses) return emitResponses(res,groups,{writer})
  res.writeHead(200, {'Content-Type':'text/event-stream', 'Cache-Control':'no-store'})
  res.flushHeaders()
  for await (const group of groups) {
    const visible = writer && group.join('')
    res.write(group.map(content =>
      'data: '+JSON.stringify({object:'chat.completion.chunk',choices:[{index:0,delta:{content},finish_reason:null}]})+'\n\n').join(''))
    // One timestamp per application write, regardless of how TCP or Fetch
    // later splits or combines the SSE records. Exclude the final sentinel.
    writer?.mark(visible)
  }
  res.end('data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
}

const server = createServer((req,res) => {
  if (req.method !== 'GET') return res.writeHead(405).end()
  if (req.url === '/') {
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'"})
    return res.end('<!doctype html><output></output><script src="/recorder.js"></script>')
  }
  if (scripts.has(req.url)) return res.writeHead(200,{'Content-Type':'text/javascript'}).end(scripts.get(req.url))
  const mode = endpoints.find(name => req.url === '/'+name)
  if (mode) {
    if (stages) {
      if (writers.has(mode)) return res.writeHead(409).end()
      writers.set(mode,createWriteRecorder())
    }
    emit(res,mode === 'server',writers.get(mode)).catch(() => res.destroy())
    return
  }
  res.writeHead(404).end()
})

// Runs in Chromium. The receipt mark is at application delivery, after SSE
// parsing. The commit mark follows the actual append, before any screen paint.
async function measure({mode,path,hold,release,text,useSDK,format}) {
  const {capture,captureUIMessage,formatOf} = await import('/protocol.js')
  const output = document.querySelector('output')
  output.replaceChildren()
  const trace = createStreamprint()
  const start = performance.now()
  const response = await fetch(path,{cache:'no-store', signal:AbortSignal.timeout(15000)})
  if (!response.ok) throw Error('Loopback request failed')
  if (formatOf(response.headers.get('content-type')) !== 'sse') throw Error('Expected SSE')
  let index = 0, pending = ''
  function onText(delta) {
    trace.receive(delta)
    pending += delta
    const i = index++
    if (mode === 'ui' && i >= hold && i < release) return
    output.append(pending)
    trace.commit(pending)
    pending = ''
  }
  let input = response
  let held = false
  if (mode === 'reader') {
    // Delay one raw Fetch block before parsing. Backpressure keeps later
    // blocks in order without blocking the browser's main thread.
    const delayed = response.body.pipeThrough(new TransformStream({
      async transform(bytes,controller) {
        if (!held && index >= hold) {
          held = true
          await new Promise(resolve => setTimeout(resolve,800))
        }
        controller.enqueue(bytes)
      }
    }))
    input = new Response(delayed,{status:response.status,headers:response.headers})
  }
  const wire = useSDK
    ? await captureUIMessage(input, start, onText)
    : await capture(input.body, format, start, onText)
  if (mode === 'reader' && !held) throw Error('No Fetch block remained for the reader hold')
  if (output.textContent !== text || wire.events.length !== index)
    throw Error('The rendered text or event count changed')
  return trace.finish()
}

async function run() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
  try {
    const page = await browser.newPage()
    const origin = 'http://127.0.0.1:'+server.address().port
    await page.goto(origin)
    const rows = []
    for (const mode of cases) {
      const path = endpoints.includes(mode) ? '/'+mode : '/steady'
      const pair = await page.evaluate(measure, {mode,path,hold,release,text,useSDK,format})
      if (stages) {
        rows.push({mode,pair,writer:writers.get(mode).finish()})
        continue
      }
      const stats = metrics.analyzePair(pair)
      const [receipt,commit] = stats.traces
      assert.equal(receipt.events.length, frames.length)
      assert.equal(receipt.total, frames.length)
      assert.equal(commit.events.length, frames.length - (mode === 'ui' ? release-hold : 0))
      rows.push({mode,pair,receiptGapMs:receipt.gap,commitGapMs:commit.gap,
        uiP95Ms:stats.p95,uiMaxMs:stats.max,peakCodePoints:stats.peak})
    }
    return rows
  } finally {
    await browser.close()
  }
}

function comparePairs(rows) {
  // Compare the observed signals rather than enforcing exact wall times.
  const [baseline,serverHold,uiHold] = rows
  const minimum = (release-hold)*interval*0.75
  assert(serverHold.receiptGapMs > minimum && serverHold.commitGapMs > minimum,
    'The hold was not observed at the SSE reader')
  assert(uiHold.uiP95Ms > minimum && uiHold.commitGapMs > minimum,
    'The hold was not observed in the UI queue')
  assert(serverHold.receiptGapMs > Math.max(uiHold.receiptGapMs,baseline.receiptGapMs)*2 &&
    uiHold.uiP95Ms > Math.max(serverHold.uiP95Ms,baseline.uiP95Ms)*2,
    'Timing noise obscured the contrast. Rerun on a less busy host.')
  return {
    summary:rows.map(({pair,...summary}) => summary),
    svg:compareStreams(Object.fromEntries(rows.map(({mode,pair}) => [mode,pair])))
  }
}

server.listen(0,'127.0.0.1')
await once(server,'listening')
try {
  const label = useSDK ? 'AI SDK UI' : messages ? 'Messages' : responses ? 'Responses' : 'Chat Completions'
  console.log(`Loopback · ${label} · ${cases.length} conditions · ${check ? 'check only' : 'save recordings'}`)
  const rows = await run()
  const {summary,svg,burst} = stages ? compareStages(rows,{separateWrites:useSDK}) : comparePairs(rows)
  console.table(summary)
  if (burst) {
    const {writes,receipts} = burst
    console.log(`Server hold · positions 13–37 · ${writes.count} write${writes.count===1?'':'s'} in ${writes.spanMs} ms` +
      ` · ${receipts.count} receipts in ${receipts.spanMs} ms (${receipts.timestamps} distinct timestamp${receipts.timestamps===1?'':'s'})`)
  }
  if (!check) {
    await mkdir('.local',{recursive:true})
    const prefix = useSDK ? 'ai-sdk' : format !== 'sse' ? format : stages ? 'stages' : 'loopback'
    const dir = await mkdtemp('.local/'+prefix+'-')
    for (const {mode,pair,writer} of rows) {
      await writeFile(join(dir,mode+'.json'),JSON.stringify(pair)+'\n')
      if (writer) await writeFile(join(dir,mode+'-writes.json'),JSON.stringify(writer)+'\n')
    }
    await writeFile(join(dir,'comparison.svg'),svg)
    console.log('Open '+join(dir,'comparison.svg')+' or import the JSON files into Streamprint.')
  }
} finally {
  server.close()
  server.closeAllConnections()
}
