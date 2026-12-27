import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import metrics from '../shared/metrics.js'
import {alignStages} from '../shared/align.js'
import {alignmentPrint} from '../shared/alignment-print.js'

const single = events => ({version:1,events})
const track = events => metrics.summarize(single(events))
const pair = (received,committed) => ({pair:metrics.analyzePair({version:1,kind:'receipt-commit',received,committed})})
const file = name => 'examples/stages/'+name+'.json'
const run = (args,input='') => {
  const result = spawnSync(process.execPath,['align.js',...args],{
    cwd:new URL('../',import.meta.url),encoding:'utf8',timeout:10000,input
  })
  assert.ifError(result.error)
  return result
}

test('a delayed reader, server buffering and slow DOM writes separate at the same text position', () => {
  for (const [mode,serverElapsedMs,receiptElapsedMs,shiftMs,uiWaitMs] of [
    ['reader',410,1212,802,0],['server',1224,1224,0,0],['ui',408,409,1,814]
  ]) {
    const files = [file(mode+'-writes'),file(mode)]
    const json = run([...files,'--json','--point','13'])
    assert.equal(json.status,0)
    assert.equal(json.stderr,'')
    const result = JSON.parse(json.stdout)
    assert.deepEqual(result.selected,{point:13,serverElapsedMs,receiptElapsedMs,shiftMs,uiWaitMs})
    if (mode === 'server') continue
    const svg = run([...files,'--svg'])
    assert.equal(svg.status,0)
    assert.equal(svg.stdout,readFileSync(new URL('../examples/stages/'+mode+'-alignment.svg',import.meta.url),'utf8'))
  }
})

test('only changes since the first text survive independent clock offsets and mismatched batch boundaries', () => {
  function measure(w,a) {
    return alignStages(track([[w,1],[w+50,4]]),
      pair([[a,2],[a+10,2],[a+60,1]],[[a+5,1],[a+15,3],[a+60,1]]),2)
  }
  const before = measure(90000,100)
  const after = measure(0,300000)
  assert.deepEqual(before.summary,after.summary)
  assert.deepEqual(before.bins,after.bins)
  assert.deepEqual(before.summary.minShift,{point:2,ms:-50})
  assert.deepEqual(before.summary.maxShift,{point:5,ms:10})
  assert.deepEqual(before.summary.maxWait,{point:2,ms:15})
  assert.equal(before.summary.lastShiftMs,10)
  assert.equal(before.inspect().point,2)
  assert.deepEqual(before.inspect(1),{point:1,serverElapsedMs:0,receiptElapsedMs:0,shiftMs:0,uiWaitMs:5})
  assert.deepEqual(before.inspect(4),{point:4,serverElapsedMs:50,receiptElapsedMs:10,shiftMs:-40,uiWaitMs:5})
  assert.throws(()=>before.inspect(6),/code point/)
})

test('range sweep and chart columns agree with a per-code-point oracle on random split and merge patterns', () => {
  let seed = 127
  function random(n) {
    seed = (Math.imul(seed,1664525)+1013904223)>>>0
    return seed%n
  }
  function chunks(n,base) {
    const rows = []
    while (n) {
      const length = Math.min(n,1+random(8))
      rows.push([base+=random(18),length])
      n -= length
    }
    return rows
  }
  const expand = events => events.flatMap(([t,n])=>Array(n).fill(t))
  for (let trial=0; trial<100; trial++) {
    const n = 1+random(128)
    const server = chunks(n,1000), app = chunks(n,0), dom = chunks(n,0)
    const w = expand(server), a = expand(app)
    let offset = 0
    for (const row of dom) row[0] = Math.max(row[0],a[(offset+=row[1])-1])
    const d = expand(dom)
    const {summary,inspect,bins} = alignStages(track(server),pair(app,dom),1+random(30))
    const shift = a.map((t,i)=>t-a[0]-(w[i]-w[0]))
    const wait = d.map((t,i)=>t-a[i])
    const extreme = (values,ms) => ({point:values.indexOf(ms)+1,ms})
    assert.deepEqual(summary.minShift,extreme(shift,Math.min(...shift)))
    assert.deepEqual(summary.maxShift,extreme(shift,Math.max(...shift)))
    assert.deepEqual(summary.maxWait,extreme(wait,Math.max(...wait)))
    assert.equal(summary.lastShiftMs,shift.at(-1))
    const size = shift.map((s,i)=>Math.max(Math.abs(s),wait[i]))
    assert.equal(inspect().point,size.indexOf(Math.max(...size))+1)
    for (let i=0;i<n;i++) {
      assert.deepEqual(inspect(i+1),{point:i+1,serverElapsedMs:w[i]-w[0],receiptElapsedMs:a[i]-a[0],
        shiftMs:shift[i],uiWaitMs:wait[i]})
    }
    for (let j=0;j<bins.length;j++) {
      const start = Math.ceil(j*n/bins.length), end = Math.ceil((j+1)*n/bins.length)
      assert.deepEqual(bins[j],{low:Math.min(...shift.slice(start,end)),high:Math.max(...shift.slice(start,end)),
        wait:Math.max(...wait.slice(start,end))})
    }
  }
})

test('a single trace has no invented UI wait and preserves both signs in one chart column', () => {
  const aligned = alignStages(track([[0,2],[20,1]]),{trace:track([[10,1],[15,2]])},1)
  assert.deepEqual(aligned.bins,[{low:-15,high:5,wait:0}])
  assert.deepEqual(aligned.inspect(),{point:3,serverElapsedMs:20,receiptElapsedMs:5,shiftMs:-15})
  assert(!('maxWait' in aligned.summary))
  const {summary,bins,inspect} = alignStages(track([[100,1]]),{trace:track([[1,1]])},256)
  const svg = alignmentPrint({...summary,selected:inspect()},bins)
  assert.doesNotMatch(svg,/NaN|Infinity|undefined|UI wait|DOM/)
  assert.equal(inspect().shiftMs,0)
  assert.throws(()=>alignStages(track([[0,1]]),{trace:track([[0,1]])},4097),/columns/)
})

test('large batches preserve narrow spikes and last position without expanding 500 billion code points', () => {
  const server = Array.from({length:50000},(_,i)=>[i,10000000])
  const app = server.map(([t,n])=>[t===10000?10001:t,n])
  const {summary,bins,inspect} = alignStages(track(server),pair(app,app),256)
  assert.equal(summary.codePoints,500000000000)
  assert.deepEqual(summary.maxShift,{point:100000000001,ms:1})
  assert.equal(inspect(500000000000).shiftMs,0)
  assert.equal(bins.filter(b=>b.high===1).length,1)
  const svg = alignmentPrint({...summary,selected:inspect()},bins)
  assert(svg.length<25000)
  assert.doesNotMatch(svg,/NaN|Infinity|undefined/)
})

test('CLI accepts one pipe, keeps metadata private and reports catching up at a requested position', () => {
  const data = JSON.parse(readFileSync(new URL('../examples/stages/reader.json',import.meta.url)))
  const body = JSON.stringify({...data,extra:'private-input'})
  for (const flag of [[],['--svg'],['--json']]) {
    const result = run([file('reader-writes'),'-','--point=36',...flag],body)
    assert.equal(result.status,0)
    assert.doesNotMatch(result.stdout,/private-input|examples\/stages|<script/)
    if (!flag.length) assert.match(result.stdout,/Receipt shift \+20 ms/)
  }
  const result = run(['-',file('ui-writes'),'--json'],JSON.stringify({...single([[0,48]]),extra:'private-input'}))
  assert.equal(result.status,0)
  assert(!('uiWaitMs' in JSON.parse(result.stdout).selected))
  assert(!result.stdout.includes('private-input'))
})

test('alignment budgets find transient shifts and DOM waits even when the last point looks healthy', () => {
  for (const [mode,shiftMs,shiftPoint,waitMs,waitPoint] of [
    ['steady',-1,3,0,1],['server',-1,4,0,1],['reader',802,13,0,1],['ui',1,2,814,13]
  ]) {
    const args = [file(mode+'-writes'),file(mode),'--point','48']
    const before = JSON.parse(run([...args,'--json']).stdout)
    assert(!('checks' in before || 'status' in before))
    assert.equal(Math.abs(before.selected.shiftMs),1)
    assert.equal(before.selected.uiWaitMs,0)
    const flags = ['--max-ui-wait-ms','200','--max-abs-shift-ms=200']
    const result = run([...args,...flags,'--json'])
    const {checks,status,...unchanged} = JSON.parse(result.stdout)
    assert.deepEqual(unchanged,before)
    assert.deepEqual(checks,[
      {name:'max-abs-shift-ms',limitMs:200,actualMs:Math.abs(shiftMs),shiftMs,point:shiftPoint,
        status:mode==='reader'?'fail':'pass'},
      {name:'max-ui-wait-ms',limitMs:200,actualMs:waitMs,point:waitPoint,status:mode==='ui'?'fail':'pass'}
    ])
    const failure = mode==='reader' || mode==='ui'
    assert.equal(status,failure?'fail':'pass')
    assert.equal(result.status,failure?1:0)
    assert.equal(result.stderr,'')
    if (failure) {
      const text = run([...args,...flags])
      assert.equal(text.status,1)
      assert.match(text.stdout,mode==='reader' ? /FAIL  --max-abs-shift-ms 200 · shift \+802 ms at #13/
        : /FAIL  --max-ui-wait-ms 200 · wait 814 ms at #13/)
    }
  }
})

test('a CPU frame passes at the inclusive boundary and fails below it, independently of --point', () => {
  const dir = 'examples/stories/aligned/'
  for (const [policy,limit,code,actualMs,point] of [
    ['frame',18,0,18,312],['frame',17,1,18,312],['immediate',0,0,0,1]
  ]) {
    const result = run([dir+'server-writes.json',dir+policy+'.json','--json','--point=311',
      '--max-abs-shift-ms=2','--max-ui-wait-ms='+limit])
    assert.equal(result.status,code)
    const {checks,selected} = JSON.parse(result.stdout)
    assert.equal(selected.uiWaitMs,0)
    assert.equal(checks[0].status,'pass')
    assert.equal(checks[0].actualMs,2)
    assert.equal(checks[1].actualMs,actualMs)
    assert.equal(checks[1].point,point)
  }
})

test('absolute shift keeps the earlier sign on ties and detects catching up on a receipt-only track', () => {
  const writer = file('steady-writes')
  const {events} = JSON.parse(readFileSync(new URL('../'+writer,import.meta.url)))
  for (const [first,second] of [[-10,10],[10,-10],[-10,3]]) {
    const received = events.map(([time,n],i)=>[time+1000+(i===1?first:i===2?second:0),n])
    const body = JSON.stringify({...single(received),extra:'private-input'})
    const result = run([writer,'-','--max-abs-shift-ms=9','--json'],body)
    assert.equal(result.status,1)
    assert(!result.stdout.includes('private-input'))
    assert.deepEqual(JSON.parse(result.stdout).checks,[
      {name:'max-abs-shift-ms',limitMs:9,actualMs:10,point:2,shiftMs:first,status:'fail'}
    ])
    assert.equal(run([writer,'-','--max-abs-shift-ms=10'],body).status,0)
  }
})

test('unavailable UI timing takes precedence over a failed shift without fabricating a wait', () => {
  const args = [file('steady-writes'),'-','--max-abs-shift-ms=0','--max-ui-wait-ms=0']
  const body = JSON.stringify(single([[0,48]]))
  const result = run([...args,'--json'],body)
  assert.equal(result.status,2)
  assert.equal(result.stderr,'')
  const {status,checks} = JSON.parse(result.stdout)
  assert.equal(status,'unavailable')
  assert.equal(checks[0].status,'fail')
  assert.deepEqual(checks[1],{name:'max-ui-wait-ms',limitMs:0,point:null,actualMs:null,status:'unavailable'})
  const text = run(args,body)
  assert.equal(text.status,2)
  assert.match(text.stdout,/UNAVAILABLE  --max-ui-wait-ms 0 · requires a receipt-commit pair/)
  assert.doesNotMatch(text.stdout,/null|undefined|NaN/)
})

test('misordered types, mismatched totals, bad flags and private input fail cleanly', () => {
  const files = [file('reader-writes'),file('reader')]
  for (const args of [['-','-'],['private-input',files[1]],[files[1],files[0]],
    [files[0],'-'],[...files,'--private-input'],[...files,'--point=private-input'],
    [...files,'--point','1','--point','2'],[...files,'--point','0'],[...files,'--point','49'],
    [...files,'--point=1.2'],[...files,'--json','--svg'],
    [...files,'--max-abs-shift-ms=-1'],[...files,'--max-abs-shift-ms=1.5'],
    [...files,'--max-ui-wait-ms=9007199254740992'],[...files,'--max-abs-shift-ms=private-input'],
    [...files,'--max-ui-wait-ms=0','--max-ui-wait-ms=0'],[...files,'--max-abs-shift-ms=1','--svg'],
    [...files,'--max-ui-wait-ms'],[...files,'--max-abs-shift-ms=']]) {
    const result = run(args,JSON.stringify({...single([[0,1]]),extra:'private-input'}))
    assert.equal(result.status,2)
    assert.equal(result.stdout,'')
    assert(result.stderr.length>0)
    assert(!result.stderr.includes('private-input'))
  }
})
