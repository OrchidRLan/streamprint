// One real model request, two rendering policies in the same browser tab.
// The model is loaded before timing starts. No artificial hold or token timer.
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setImmediate as yieldTurn} from 'node:timers/promises'
import {readFile, mkdtemp, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {basename,join} from 'node:path'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import metrics from '../../shared/metrics.js'
import {renderDial} from '../../shared/print.js'
import {directory,expected,loadStories,steps} from './model.js'

async function stream(res,decode) {
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
  res.flushHeaders()
  for (const content of decode()) {
    if (res.destroyed) return
    const record = JSON.stringify({choices:[{index:0,delta:{content}}]})
    if (!res.write('data: '+record+'\n\n')) await once(res,'drain')
    await yieldTurn()
  }
  res.end('data: [DONE]\n\n')
}

async function localServer(decode) {
  const scripts = new Map()
  for (const name of ['recorder.js','protocol.js']) {
    scripts.set('/'+name,await readFile(new URL('../../'+name,import.meta.url)))
  }
  let used = false
  const server = createServer((req,res) => {
    if (req.method !== 'GET') return res.writeHead(405).end()
    if (req.url === '/') {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'"})
      return res.end('<!doctype html><pre></pre><pre></pre><script src="/recorder.js"></script>')
    }
    if (scripts.has(req.url)) return res.writeHead(200,{'Content-Type':'text/javascript'}).end(scripts.get(req.url))
    if (!used && req.url === '/stream') {
      used = true
      stream(res,decode).catch(()=>res.destroy())
      return
    }
    res.writeHead(404).end()
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return server
}

// Runs in Chromium. One callback timestamp is shared by both recorders.
// Each commit has its own timestamp, taken just after the DOM mutation.
async function measure(expected) {
  const {capture} = await import('/protocol.js')
  const [first,second] = document.querySelectorAll('pre')
  let mark = 0, pending = '', scheduled = null
  const immediate = createStreamprint(()=>mark)
  const frame = createStreamprint(()=>mark)
  const start = performance.now()
  const response = await fetch('/stream',{signal:AbortSignal.timeout(15000)})
  if (!response.ok) throw Error('Model response unavailable')
  function flush() {
    second.append(pending)
    mark = performance.now()-start
    frame.commit(pending)
    pending = ''
    scheduled = null
  }
  await capture(response.body,'sse',start,delta => {
    mark = performance.now()-start
    immediate.receive(delta)
    frame.receive(delta)
    first.append(delta)
    mark = performance.now()-start
    immediate.commit(delta)
    pending += delta
    if (!scheduled) scheduled = new Promise((resolve,reject) => {
      requestAnimationFrame(() => {
        try {
          flush()
          resolve()
        } catch (error) {
          reject(error)
        }
      })
    })
  })
  if (scheduled) await scheduled
  const data = new TextEncoder().encode(first.textContent)
  const hash = await crypto.subtle.digest('SHA-256',data)
  const actual = Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
  if (actual!==expected || first.textContent!==second.textContent)
    throw Error('The two DOM outputs must match the published greedy example')
  return {immediate:immediate.finish(),frame:frame.finish()}
}

async function run() {
  if (process.argv.slice(2).some(arg=>arg!=='--check')) throw Error('Usage: node tools/stories/run.js [--check]')
  const decode = await loadStories()
  const server = await localServer(decode)
  let browser
  try {
    browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
    const page = await browser.newPage()
    await page.goto('http://127.0.0.1:'+server.address().port)
    const traces = await page.evaluate(measure,expected)
    assert.deepEqual(traces.immediate.received,traces.frame.received)
    assert.equal(traces.immediate.committed.length,steps)
    console.log('Verified both DOM outputs against the greedy reference.')
    console.log('Node',process.version,'· Chromium',browser.version())
    console.table(Object.entries(traces).map(([policy,trace]) => {
      const stats = metrics.analyzePair(trace)
      const [a,b] = stats.traces
      assert.equal(a.events.length,steps)
      assert.equal(a.total,565)
      return {policy,receipts:a.events.length,writes:b.events.length,firstMs:a.first,
        lastReceiptMs:a.end,lastWriteMs:b.end,p95Ms:stats.p95,maxWaitMs:stats.max,peak:stats.peak}
    }))
    if (!process.argv.includes('--check')) {
      const dir = await mkdtemp(join(fileURLToPath(directory),'run-'))
      for (const [policy,trace] of Object.entries(traces)) {
        await writeFile(join(dir,policy+'.json'),JSON.stringify(trace)+'\n')
        await writeFile(join(dir,policy+'.svg'),renderDial(metrics.analyzePair(trace)))
      }
      console.log('Saved timing data and prints in .local/stories/'+basename(dir))
    }
  } finally {
    server.close()
    server.closeAllConnections()
    await browser?.close()
  }
}

run().catch(error => {
  console.error(error.code==='ENOENT' ? 'Missing model data. Run node tools/stories/get-model.js first.' : error.message)
  process.exitCode=1
})
