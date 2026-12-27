import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createWriteRecorder} from '../server-writes.js'
import metrics from '../shared/metrics.js'
import {alignStages} from '../shared/align.js'
import {alignmentPrint} from '../shared/alignment-print.js'
import {capture} from '../protocol.js'
import {summarizeTrials} from '../tools/stories/trials.js'

test('text writes count Unicode code points, exclude empty writes and retain no payload', () => {
  let now = 1000
  const writer = createWriteRecorder(()=>now)
  assert.equal(writer.mark(''),true)
  now += 5.25
  assert.equal(writer.mark('雨🚋'),true)
  now += 0.1
  writer.mark('e\u0301')
  now += 10.5
  writer.mark('private-input')
  const result = writer.finish()
  assert.deepEqual(result,{version:1,events:[[5,2],[5,2],[16,13]]})
  assert.equal(writer.mark('late'),false)
  assert.equal(metrics.summarize(result).total,17)
  assert.throws(()=>writer.finish(),/already finished/)
  assert.throws(()=>createWriteRecorder().finish(),/No visible/)
})

test('multiple SSE deltas per write align with a reader that splits UTF-8 at every byte', async () => {
  const writer = createWriteRecorder(()=>0)
  const groups = [['雨','🚋','ab'],[' a','bc']]
  const chunks = []
  const bytes = new TextEncoder()
  for (const group of groups) {
    const visible = group.join('')
    const sse = group.map(content=>'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n').join('')
    chunks.push(bytes.encode(sse))
    writer.mark(visible)
  }
  chunks.push(bytes.encode('data: [DONE]\n\n'))
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) for (const byte of chunk) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    }
  })
  const received = metrics.summarize(await capture(body,'sse'))
  const sent = metrics.summarize(writer.finish())
  assert.deepEqual(sent.events,[[0,4],[0,4]])
  assert.deepEqual(received.events.map(e=>e[1]),[1,1,2,2,2])
  assert.equal(alignStages(sent,{trace:received}).summary.codePoints,8)
})

test('a bad mark invalidates the whole recording and does not throw on the streaming path', () => {
  for (const bad of ['private-input\ud800','\udc00',null,[],{content:'private-input'},Buffer.of(1),42]) {
    const writer = createWriteRecorder()
    assert(writer.mark('before'))
    assert.equal(writer.mark(bad),false)
    assert.equal(writer.mark('after'),false)
    assert.throws(()=>writer.finish(),err=>!err.message.includes('private-input') && /string|Unicode/.test(err.message))
  }
})

test('the server clock must be finite and monotonic even between rounded milliseconds', () => {
  const failClock = ()=>{throw Error('private-input')}
  for (const bad of [NaN,Infinity,undefined,'private-input',0.1,86400000.01,failClock]) {
    let now = 0
    const writer = createWriteRecorder(()=>typeof now==='function' ? now() : now)
    now = 0.25
    assert(writer.mark('first'))
    now = bad
    assert.equal(writer.mark('second'),false)
    assert.throws(()=>writer.finish(),err=>/clock/i.test(err.message) && !err.message.includes('private-input'))
  }
  const invalid = createWriteRecorder(failClock)
  assert.equal(invalid.mark('ignore'),false)
  assert.throws(()=>invalid.finish(),{message:'Expected a finite clock reading in milliseconds.'})
})

test('server trace limits are inclusive and overflows never publish a partial prefix', () => {
  let now = 0
  const writer = createWriteRecorder(()=>now)
  now = 86400000
  for (let i=0;i<50000;i++) assert(writer.mark('x'))
  assert.equal(metrics.summarize(writer.finish()).events.length,50000)
  const tooMany = createWriteRecorder(()=>now)
  for (let i=0;i<50000;i++) tooMany.mark('x')
  assert.equal(tooMany.mark('x'),false)
  assert.throws(()=>tooMany.finish(),/50,000/)
  const atLimit = createWriteRecorder(()=>0)
  assert(atLimit.mark('x'.repeat(10000000)))
  assert.equal(metrics.summarize(atLimit.finish()).total,10000000)
  const huge = createWriteRecorder()
  assert.equal(huge.mark('x'.repeat(10000001)),false)
  assert.throws(()=>huge.finish(),/10 million/)
})

const file = name => readFileSync(new URL('../examples/stories/aligned/'+name,import.meta.url),'utf8')
const original = () => ({writer:JSON.parse(file('server-writes.json')),
  immediate:JSON.parse(file('immediate.json')),frame:JSON.parse(file('frame.json'))})

test('the CPU run records the same 256 pieces from server write to both DOM outputs', () => {
  const trial = original()
  const writer = metrics.summarize(trial.writer)
  const {runs:[run]} = summarizeTrials([trial])
  assert.equal(writer.events.length,256)
  assert.equal(writer.total,565)
  assert.deepEqual(Object.keys(trial.writer).sort(),['events','version'])
  for (const pair of [trial.immediate,trial.frame])
    assert.deepEqual(Object.keys(pair).sort(),['committed','kind','received','version'])
  assert.equal(run.immediate.writes,256)
  assert.equal(run.frame.writes,7)
  assert.equal(run.frame.p95Ms,15)
  const pair = metrics.analyzePair(trial.frame)
  const {summary,bins,inspect} = alignStages(writer,{pair},256)
  assert.deepEqual(trial.frame.committed.slice(0,4),[[12,91],[30,120],[45,100],[63,87]])
  assert.deepEqual(summary.minShift,{point:5,ms:-1})
  assert.deepEqual(summary.maxShift,{point:92,ms:2})
  assert.deepEqual(summary.maxWait,{point:312,ms:18})
  assert.deepEqual(inspect(311),{point:311,serverElapsedMs:43,receiptElapsedMs:43,shiftMs:0,uiWaitMs:0})
  assert.deepEqual(inspect(312),{point:312,serverElapsedMs:44,receiptElapsedMs:43,shiftMs:-1,uiWaitMs:18})
  assert.equal(alignStages(writer,{pair:metrics.analyzePair(trial.immediate)}).inspect(312).uiWaitMs,0)
  const at45 = pair.snapshot(45)
  assert.equal(at45.waitingCodePoints,2)
  assert.equal(at45.received.codePoints,313)
  assert.equal(at45.committed.codePoints,311)
  assert.equal(at45.oldestWaitMs,0)
  assert.equal(alignmentPrint({...summary,selected:inspect(312)},bins),file('shift.svg'))
})

test('a server trace with equal totals but different piece sizes fails the CPU fixture check', () => {
  const trial = original()
  const events = trial.writer.events
  const first = events.findIndex(([,size])=>size>1)
  events[first][1]--
  events[first+1][1]++
  assert.equal(metrics.summarize(trial.writer).total,565)
  assert.throws(()=>summarizeTrials([trial]),/piece by piece/)
})
