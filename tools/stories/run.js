// One real model request, two rendering policies in the same browser tab.
// The model is loaded before timing starts. No artificial hold or token timer.
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setImmediate as yieldTurn} from 'node:timers/promises'
import {readFile, mkdtemp, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {basename,join} from 'node:path'
import {chromium} from 'playwright'
import metrics from '../../shared/metrics.js'
import {createWriteRecorder} from '../../server-writes.js'
import {renderDial} from '../../shared/print.js'
import {directory,expected,loadStories} from './model.js'
import {printStudy,runOptions,summarizeTrials} from './trials.js'
import {renderStudy} from './plot.js'

async function stream(res,decode,writer) {
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
  res.flushHeaders()
  for (const content of decode()) {
    if (res.destroyed) return
    const record = JSON.stringify({choices:[{index:0,delta:{content}}]})
    const ready = res.write('data: '+record+'\n\n')
    writer.mark(content)
    if (!ready) await once(res,'drain')
    await yieldTurn()
  }
  res.end('data: [DONE]\n\n')
}

async function localServer(decode) {
  const scripts = new Map()
  for (const name of ['recorder.js','protocol.js']) {
    scripts.set('/'+name,await readFile(new URL('../../'+name,import.meta.url)))
  }
  let writer
  const server = createServer((req,res) => {
    if (req.method !== 'GET') return res.writeHead(405).end()
    if (req.url === '/') {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'"})
      return res.end('<!doctype html><pre></pre><pre></pre><script src="/recorder.js"></script>')
    }
    if (scripts.has(req.url)) return res.writeHead(200,{'Content-Type':'text/javascript'}).end(scripts.get(req.url))
    if (!writer && req.url === '/stream') {
      writer = createWriteRecorder()
      stream(res,decode,writer).catch(()=>res.destroy())
      return
    }
    res.writeHead(404).end()
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return {server,finishWrites:()=>writer.finish()}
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

async function trial(browser,decode) {
  const {server,finishWrites} = await localServer(decode)
  let page
  try {
    page = await browser.newPage()
    await page.goto('http://127.0.0.1:'+server.address().port)
    const pairs = await page.evaluate(measure,expected)
    return {...pairs,writer:finishWrites()}
  } finally {
    server.close()
    server.closeAllConnections()
    await page?.close()
  }
}

async function run() {
  const {count,check} = runOptions(process.argv.slice(2))
  const decode = await loadStories()
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
  const trials = []
  try {
    for (let i=0; i<count; i++) trials.push(await trial(browser,decode))
  } finally {
    await browser.close()
  }
  const study = summarizeTrials(trials)
  console.log('Verified server writes against app receipts and both DOM outputs against the greedy reference (256 pieces, 565 code points).')
  console.log('Node',process.version,'· Chromium',browser.version())
  printStudy(study)
  if (check) return
  const dir = await mkdtemp(join(fileURLToPath(directory),'run-'))
  if (count===1) {
    const {writer,...pairs} = trials[0]
    await writeFile(join(dir,'server-writes.json'),JSON.stringify(writer)+'\n')
    for (const [policy,trace] of Object.entries(pairs)) {
      await writeFile(join(dir,policy+'.json'),JSON.stringify(trace)+'\n')
      await writeFile(join(dir,policy+'.svg'),renderDial(metrics.analyzePair(trace)))
    }
  } else {
    const lines = trials.flatMap(({immediate,frame})=>[JSON.stringify(immediate),JSON.stringify(frame)])
    await writeFile(join(dir,'trials.ndjson'),lines.join('\n')+'\n')
    const writes = trials.map(({writer})=>JSON.stringify(writer))
    await writeFile(join(dir,'server-writes.ndjson'),writes.join('\n')+'\n')
    await writeFile(join(dir,'summary.json'),JSON.stringify(study,null,2)+'\n')
    await writeFile(join(dir,'trials.svg'),renderStudy(trials))
  }
  console.log('Saved results in .local/stories/'+basename(dir))
}

run().catch(error => {
  console.error(error.code==='ENOENT' ? 'Missing model data. Run node tools/stories/get-model.js first.' : error.message)
  process.exitCode=1
})
