import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import metrics from '../shared/metrics.js'
import reporting from '../shared/report.js'

const recorder = readFileSync(new URL('../recorder.js',import.meta.url),'utf8')
const createStreamprint = runInNewContext(recorder + '\n;createStreamprint')
const {analyzePair, plotSteps} = metrics
const pair = (received, committed) => ({version:1,kind:'receipt-commit',received,committed})

test('a text position identifies a single event even when several have the same timestamp', () => {
  const [app,dom] = analyzePair(pair([[5,1],[5,2],[5,3]],[[5,4],[5,2]])).traces
  assert.deepEqual(Array.from({length:6},(_,i)=>app.batchSizeAtOffset(i)),[1,2,2,3,3,3])
  assert.deepEqual(Array.from({length:6},(_,i)=>dom.batchSizeAtOffset(i)),[4,4,4,4,2,2])
  for (const i of [-1,0.5,6,NaN]) assert.equal(app.batchSizeAtOffset(i),undefined)
  const huge = metrics.summarize({version:1,events:Array(50000).fill([5,10000000])})
  assert.equal(huge.batchSizeAtOffset(499999999999),10000000)
  assert.equal(huge.batchSizeAtOffset(500000000000),undefined)
})

test('recording counts Unicode code points and stores only times and lengths', () => {
  let now = 100
  const r = createStreamprint(() => now)
  r.receive('')
  r.receive('🌧雨')
  now += 3
  r.receive('private')
  now += 7
  r.commit('🌧雨priv')
  now += 2
  r.commit('ate')
  const saved = JSON.parse(JSON.stringify(r.finish()))
  assert.deepEqual(saved, pair([[0,2],[3,7]], [[10,6],[12,3]]))
  assert.throws(() => r.receive('after'), /finished/)
  const stats = analyzePair(saved)
  assert.equal(stats.p95,10)
  assert.equal(stats.peak,9)
  assert.equal(stats.at,3)
  assert.equal(stats.backlogAt(10),3)
})

test('a recording rejects impossible ordering and can finish after a delayed flush', () => {
  let now = 8
  const r = createStreamprint(() => now)
  assert.throws(() => r.finish(), /No visible/)
  assert.throws(() => r.receive('\ud83c'), /Unicode/)
  assert.throws(() => r.commit('hello'), /before receipt/)
  r.receive('hello')
  assert.throws(() => r.finish(), /Uncommitted/)
  now--
  assert.throws(() => r.commit('hello'), /monotonic/)
  now++
  r.commit('hello')
  assert.equal(analyzePair(r.finish()).peak, 0)
})

test('imports require explicit pairing, equal lengths and causal commits', () => {
  assert.throws(() => analyzePair({version:1,events:[[0,3]]}), /pair/)
  assert.throws(() => analyzePair(pair([[0,2]],[[1,3]])), /totals/)
  assert.throws(() => analyzePair(pair([[1,1],[3,2]],[[2,2],[4,1]])), /before receipt/)
  assert.throws(() => analyzePair(pair([[3,0]],[[3,0]])), /Invalid/)
})

test('p95 weights code points, including a partial commit on the rank boundary', () => {
  const stats = analyzePair(pair([[0,100]],[[1,95],[500,5]]))
  assert.deepEqual([stats.p95, stats.max, stats.peak], [1,500,100])
  assert.equal(analyzePair(pair([[0,100]],[[1,94],[500,6]])).p95,500)
})

test('aggregate delay and pending counts match a per-code-point oracle across random batch splits', () => {
  let seed = 12
  const random = n => (seed = (seed * 16807) % 2147483647) % n
  for (let trial=0; trial<100; trial++) {
    const receive = [], commit = []
    let sent = 0, shown = 0
    for (let i=0; i<40; i++) {
      sent += random(3)
      shown = Math.max(sent,shown) + random(3)
      receive.push(sent)
      commit.push(shown)
    }
    function group(times) {
      const groups = []
      for (const t of times) {
        if (groups.at(-1)?.[0] === t && random(2)) groups.at(-1)[1]++
        else groups.push([t,1])
      }
      return groups
    }
    const stats = analyzePair(pair(group(receive),group(commit)))
    const delays = receive.map((t,i) => commit[i]-t).sort((a,b)=>a-b)
    assert.deepEqual(stats.flow, receive.map((t,i) => [t,commit[i]]))
    assert.equal(stats.p95,delays[37])
    assert.equal(stats.max,delays.at(-1))
    const {domGap} = reporting.createReport({pair:stats})
    const duration = Math.max(...commit.slice(1).map((t,i) => t-commit[i]))
    const start = commit.find((t,i) => commit[i+1]-t === duration)
    const end = start + duration
    let peak = 0, nonemptyMs = 0, waitingDuringGap = 0
    for (let t=0; t<=shown; t++) {
      const backlog = receive.filter((r,i) => r<=t && commit[i]>t).length
      assert.equal(stats.backlogAt(t),backlog)
      const cursor = stats.snapshot(t)
      const first = receive.findIndex((r,i) => r<=t && commit[i]>t)
      assert.equal(cursor.waitingCodePoints,backlog)
      assert.equal(cursor.oldestWaitMs,first === -1 ? null : t-receive[first])
      if (backlog) nonemptyMs++
      if (backlog && t >= start && t < end) waitingDuringGap++
      peak = Math.max(peak,backlog)
    }
    assert.equal(stats.nonemptyMs,nonemptyMs)
    assert.equal(stats.peak,peak)
    assert.equal(stats.backlogAt(stats.at),peak)
    assert.deepEqual(domGap, duration ? {
      startMs:start, endMs:end, durationMs:duration,
      waitingAtStartCodePoints:receive.filter((t,i) => t<=start && commit[i]>start).length,
      receivedInsideCodePoints:receive.filter(t => t>start && t<end).length,
      receivedAtEndCodePoints:receive.filter(t => t===end).length,
      nonemptyMs:waitingDuringGap
    } : null)
  }
})

test('memory use follows event count, even for a 500 billion code point trace', () => {
  const events = Array.from({length:50000}, (_,i) => [i,10000000])
  const stats = analyzePair(pair(events,events.map(([t,n]) => [t+50000,n])))
  assert.equal(stats.flow.length,128)
  assert(stats.flow.every(([a,b]) => b-a === 50000))
  assert.equal(stats.peak,500000000000)
  assert.equal(stats.snapshot(49999).waitingCodePoints,500000000000)
  assert.equal(stats.snapshot(99998).oldestWaitMs,49999)
  assert.equal(stats.snapshot(99999).oldestWaitMs,null)
  assert.equal(stats.p95,50000)
})

test('documented example stays reproducible across receipt and commit boundaries', () => {
  const pair = JSON.parse(readFileSync(new URL('../examples/paired.json',import.meta.url)))
  const stats = analyzePair(pair)
  assert.deepEqual([stats.peak,stats.at,stats.p95,stats.max],[5,160,120,120])
  assert.deepEqual([159,160,200,240,280].map(stats.backlogAt),[2,5,1,2,0])
})

test('queue combines simultaneous updates, omits unchanged states and sums disjoint waits', () => {
  const stats = analyzePair(pair([[0,2],[0,1],[10,1],[40,5],[80,3]], [[0,1],[10,1],[20,2],[40,5],[100,3]]))
  assert.deepEqual(Array.from(stats.steps, p=>[...p]), [[0,2],[20,0],[80,3],[100,0]])
  assert.equal(stats.nonemptyMs,40)
  assert.equal(stats.backlogAt(-1),0)
  assert.equal(stats.backlogAt(200),0)
  const instant = analyzePair(pair([[10,1]], [[10,1]]))
  assert.equal(instant.steps.length,0)
  assert.equal(instant.backlogAt(10),0)
  assert.equal(instant.nonemptyMs,0)
})

test('dense queue plots retain ordered peaks, troughs and last values of each pixel', () => {
  const steps = [[1,2],[2,1],[3,4],[4,8],[5,0],[6,60],[7,3],[8,1],[9,5],[10,0]]
  assert.deepEqual([...plotSteps(steps,2,10)], [[1,2],[2,1],[4,8],[5,0],[6,60],[9,5],[10,0]])
  assert.equal(plotSteps(steps,10,10), steps)
  const burst = Array.from({length:100000}, (_,i)=>[i, (i*31)%81])
  const small = plotSteps(burst,300,99999)
  assert(small.length <= 4*301)
  assert(small.every(([t],i)=> i===0 || t>small[i-1][0]))
  assert.equal(small.at(-1),burst.at(-1))
})

test('the shared UI batching trace reproduces the published print', () => {
  const data = JSON.parse(readFileSync(new URL('../examples/ui-batching.json',import.meta.url)))
  const print = readFileSync(new URL('../examples/ui-batching.svg',import.meta.url),'utf8')
  const stats = analyzePair(data)
  assert.deepEqual(Array.from(stats.traces,t=>t.events.length), [83,7])
  assert.equal(stats.traces[0].end,stats.traces[1].end)
  assert(print.includes(`p95 ${stats.p95} ms · max ${stats.max} ms · peak backlog ${stats.peak} code points`))
  assert(print.includes(`Peak ${stats.peak} at ${stats.at} ms · Nonempty for ${stats.nonemptyMs.toLocaleString('en-US')} ms`))
})

test('a rare worst wait is visible without distorting sample order or exact p95', () => {
  const stats = analyzePair(pair([[0,1],[500,10000]],[[500,10001]]))
  assert.equal(stats.flow.length,128)
  assert.deepEqual(stats.flow[0],[0,500])
  assert.deepEqual(stats.flow[1],[500,500])
  assert.equal(stats.max,500)
  assert.equal(stats.p95,0)
})

test('sampling uses code-point offsets, even when receipt and commit splits differ', () => {
  const stats = analyzePair(pair([[0,128],[5,128]],[[10,64],[20,192]]))
  const buckets = new Map()
  for (const link of stats.flow) buckets.set(String(link),(buckets.get(String(link))||0)+1)
  assert.deepEqual([...buckets],[['0,10',32],['0,20',32],['5,20',64]])
})
