// Controlled server-side and UI-side holds on the same synthetic SSE stream.
// Only the fixed HTML, scripts and two synthetic endpoints are served.
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {readFile, mkdir, mkdtemp, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import metrics from '../shared/metrics.js'
import {compareStreams} from './loopback-print.js'
import {emitMessages} from './messages-fixture.js'

const text = 'Rain falls on the river. A tram hums across. 🚋 雨'
const frames = Array.from(text)
const useSDK = process.argv.includes('--ai-sdk')
const messages = process.argv.includes('--messages')
if (useSDK && messages) throw Error('Choose one loopback protocol at a time.')
const sdk = useSDK ? await import('./ai-sdk/mock.js') : null
if (sdk && process.argv.includes('--check')) await import('./ai-sdk/check-finish.js')
const hold = 12, release = 36, interval = 32
const cases = ['steady','server','ui']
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

async function emit(res, buffered) {
  const groups = schedule(res,buffered)
  if (sdk) return sdk.emitUIMessage(res,groups)
  if (messages) return emitMessages(res,groups)
  res.writeHead(200, {'Content-Type':'text/event-stream', 'Cache-Control':'no-store'})
  res.flushHeaders()
  for await (const group of groups) {
    res.write(group.map(content =>
      'data: '+JSON.stringify({object:'chat.completion.chunk',choices:[{index:0,delta:{content},finish_reason:null}]})+'\n\n').join(''))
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
  if (req.url === '/steady' || req.url === '/server') {
    emit(res,req.url === '/server').catch(() => res.destroy())
    return
  }
  res.writeHead(404).end()
})

// Runs in Chromium. The receipt mark is at application delivery, after SSE
// parsing. The commit mark follows the actual append, before any screen paint.
async function measure({mode,hold,release,text,useSDK,messages}) {
  const {capture,captureUIMessage,formatOf} = await import('/protocol.js')
  const output = document.querySelector('output')
  output.replaceChildren()
  const trace = createStreamprint()
  const start = performance.now()
  const response = await fetch(mode === 'server' ? '/server' : '/steady',
    {cache:'no-store', signal:AbortSignal.timeout(15000)})
  if (!response.ok) throw Error('Loopback request failed')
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
  const wire = useSDK
    ? await captureUIMessage(response, start, onText)
    : await capture(response.body, messages ? 'messages' : formatOf(response.headers.get('content-type')), start, onText)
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
      const pair = await page.evaluate(measure, {mode,hold,release,text,useSDK,messages})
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

server.listen(0,'127.0.0.1')
await once(server,'listening')
try {
  const rows = await run()
  console.table(rows.map(({pair,...summary}) => summary))
  const svg = compareStreams(Object.fromEntries(rows.map(({mode,pair}) => [mode,pair])))
  if (!process.argv.includes('--check')) {
    await mkdir('.local',{recursive:true})
    const dir = await mkdtemp(useSDK ? '.local/ai-sdk-' : messages ? '.local/messages-' : '.local/loopback-')
    for (const {mode,pair} of rows) {
      await writeFile(join(dir,mode+'.json'),JSON.stringify(pair)+'\n')
    }
    await writeFile(join(dir,'comparison.svg'),svg)
    console.log('Open '+join(dir,'comparison.svg')+' or import any of the three JSON files into Streamprint.')
  }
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
} finally {
  server.close()
  server.closeAllConnections()
}
