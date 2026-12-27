import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {compareStages,stageNames} from '../tools/stage-print.js'
import metrics from '../shared/metrics.js'

const fixture = file => readFileSync(new URL('../examples/stages/'+file,import.meta.url),'utf8')
const rows = stageNames.map(mode=>({
  mode,
  writer:JSON.parse(fixture(mode+'-writes.json')),
  pair:JSON.parse(fixture(mode+'.json'))
}))
const sdk = stageNames.map(mode=>({
  mode,
  writer:JSON.parse(fixture('ai-sdk/'+mode+'-writes.json')),
  pair:JSON.parse(fixture('ai-sdk/'+mode+'.json'))
}))

test('identical app bursts came from one grouped write and 25 distinct AI SDK writes', () => {
  const chat = compareStages(rows)
  const run = compareStages(sdk,{separateWrites:true})
  assert.deepEqual(chat.burst.writes,{count:1,spanMs:0,timestamps:1})
  assert.deepEqual(run.burst.writes,{count:25,spanMs:1,timestamps:2})
  for (const group of [rows,sdk]) {
    assert.deepEqual(group[1].pair.received.slice(12,37),Array(25).fill([1259,1]))
  }
  assert.deepEqual(run.burst.receipts,chat.burst.receipts)
  assert.deepEqual(run.burst.receipts,{count:25,spanMs:0,timestamps:1})
  assert.deepEqual(run.summary.map(r=>[r.writeGapMs,r.receiptGapMs,r.commitGapMs,r.uiP95Ms]),[
    [35,37,37,0],[849,850,850,0],[35,837,837,0],[35,35,847,747]
  ])
  for (const {writer,pair} of sdk) {
    assert.deepEqual(Object.keys(writer).sort(),['events','version'])
    assert.deepEqual(Object.keys(pair).sort(),['committed','kind','received','version'])
  }
  const svg = execFileSync(process.execPath,['draw.js'],{
    cwd:new URL('../examples/stages/ai-sdk/',import.meta.url),encoding:'utf8',timeout:10000
  })
  assert.equal(svg,fixture('ai-sdk/burst.svg'))
  assert.equal(svg.match(/<circle /g).length,76)
  assert.doesNotMatch(svg,/undefined|NaN|<script|PRIVATE_|🚋/)
})

test('the stage check detects an unexpected write policy or a pause at the wrong position', () => {
  assert.throws(()=>compareStages(sdk),/48-delta/)
  assert.throws(()=>compareStages(rows,{separateWrites:true}),/48-delta/)
  const wrong = structuredClone(sdk)
  const writes = wrong[1].writer.events
  writes[12][0] = writes[11][0]+1
  assert.throws(()=>compareStages(wrong,{separateWrites:true}),/pause after position 12/)
})

test('eight timing-only files reproduce the four conditions byte for byte', () => {
  for (const {pair,writer} of rows) {
    assert.deepEqual(Object.keys(writer).sort(),['events','version'])
    assert.deepEqual(Object.keys(pair).sort(),['committed','kind','received','version'])
  }
  const {svg,summary} = compareStages(rows)
  assert.equal(svg,fixture('comparison.svg'))
  assert.doesNotMatch(svg,/NaN|undefined|Infinity/)
  assert.deepEqual(summary,[
    {mode:'steady',writeGapMs:35,receiptGapMs:35,commitGapMs:35,uiP95Ms:0},
    {mode:'server',writeGapMs:850,receiptGapMs:851,commitGapMs:851,uiP95Ms:0},
    {mode:'reader',writeGapMs:35,receiptGapMs:837,commitGapMs:837,uiP95Ms:0},
    {mode:'ui',writeGapMs:35,receiptGapMs:35,commitGapMs:848,uiP95Ms:747}
  ])
})

test('the comparison is invariant to independent server and browser clock origins', () => {
  const shifted = structuredClone(rows)
  for (const [i,{writer,pair}] of shifted.entries()) {
    for (const event of writer.events) event[0] += 10000*(i+1)
    for (const event of [...pair.received,...pair.committed]) event[0] += 500*(i+1)
  }
  assert.deepEqual(compareStages(shifted),compareStages(rows))
})

test('an empty app queue during a receipt gap is consistent with either server or reader delay', () => {
  const at = i => metrics.analyzePair(rows[i].pair).snapshot(812)
  for (const i of [1,2]) {
    assert.equal(at(i).received.codePoints,12)
    assert.equal(at(i).committed.codePoints,12)
    assert.equal(at(i).waitingCodePoints,0)
  }
  assert.equal(at(3).waitingCodePoints,11)
  assert.equal(at(3).oldestWaitMs,369)
  assert.equal(rows[2].pair.received.filter(([t])=>t===1248).length,24)
  assert.equal(rows[1].writer.events.length,24)
  assert.equal(rows[2].writer.events.length,48)
})

test('the stage chart rejects missing, mislabelled, misbatched or inconclusive captures', () => {
  assert.throws(()=>compareStages(rows.slice(1)),/in order/)
  assert.throws(()=>compareStages(rows.toReversed()),/in order/)
  const wrongBatch = structuredClone(rows)
  const events = wrongBatch[1].writer.events
  events[12][1]--
  events[13][1]++
  assert.throws(()=>compareStages(wrongBatch),/48-delta/)
  const noDelay = structuredClone(rows)
  noDelay[2].pair = rows[0].pair
  assert.throws(()=>compareStages(noDelay),/indistinct/)
  const noisy = structuredClone(rows)
  noisy[2].writer.events.at(-1)[0] += 600
  assert.throws(()=>compareStages(noisy),/indistinct/)
})
