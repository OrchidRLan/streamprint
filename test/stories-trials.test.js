import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {runInNewContext} from 'node:vm'
import study from '../shared/study.js'
import metrics from '../shared/metrics.js'
import {parseTrials,runOptions,summarizeTrials} from '../tools/stories/trials.js'
import {renderStudy} from '../tools/stories/plot.js'

const file = name=>readFileSync(new URL('../examples/stories/'+name,import.meta.url))
const data = file('trials.ndjson')
const summary = (args,input)=>spawnSync(process.execPath,['tools/stories/summary.js',...args],{
  cwd:fileURLToPath(new URL('../',import.meta.url)),input,encoding:'utf8',timeout:10000
})

test('the offline study reconstructs every original event in both policies across all 12 trials',()=>{
  const window = {}
  runInNewContext(file('samples.js').toString(),{window})
  const {stories,storyTrials} = JSON.parse(JSON.stringify(window))
  const trials = study.expandTrials(stories.immediate.received,storyTrials)
  assert.deepEqual(trials,parseTrials(data))
  assert.equal(Math.max(...trials.map(t=>t.frame.committed.at(-1)[0])),98)
  const [one,five] = [0,4].map(i=>metrics.analyzePair(trials[i].frame))
  assert.deepEqual([13,14,15].map(one.backlogAt),[116,0,0])
  assert.deepEqual([13,14,15].map(five.backlogAt),[186,198,0])
})

test('the clock comparison uses all three tracks from the instrumented CPU request',()=>{
  const window = {}
  runInNewContext(file('samples.js').toString(),{window})
  const {stories,clockTrial} = JSON.parse(JSON.stringify(window))
  const trial = study.expandClockTrial(stories.immediate.received,clockTrial)
  assert.deepEqual(trial,{
    writer:JSON.parse(file('aligned/server-writes.json')),
    immediate:JSON.parse(file('aligned/immediate.json')),
    frame:JSON.parse(file('aligned/frame.json'))
  })
  assert.notDeepEqual(trial.frame.received,stories.frame.received)
})

test('the model runner accepts a bounded trial count without silently repeating',()=>{
  assert.deepEqual(runOptions([]),{count:1,check:false})
  assert.deepEqual(runOptions(['--repeat','30','--check']),{count:30,check:true})
  assert.deepEqual(runOptions(['--check','--repeat','2']),{count:2,check:true})
  for (const value of ['0','31','-1','1.2','1e1','0x3','01','--check','']) {
    assert.throws(()=>runOptions(['--repeat',value]),/Usage/)
  }
  for (const args of [['--repeat'],['--repeat','1','--repeat','2'],['--check','--check'],['unknown']])
    assert.throws(()=>runOptions(args),/Usage/)
})

test('all 12 recorded trials reproduce the queue chart and statistics',()=>{
  const trials = parseTrials(data)
  assert.equal(trials.length,12)
  for (const trial of trials) {
    for (const pair of Object.values(trial))
      assert.deepEqual(Object.keys(pair).sort(),['committed','kind','received','version'])
  }
  const {runs,ranges} = summarizeTrials(trials)
  assert.deepEqual(runs.map(r=>r.lastReceiptMs),[93,93,62,62,61,61,61,61,62,61,61,62])
  assert.deepEqual(runs.map(r=>r.frame.writes),[6,6,4,4,4,4,4,4,4,4,4,4])
  assert.deepEqual(ranges.frame.p95Ms,{min:14,median:15,max:16})
  assert.deepEqual(ranges.frame.peakCodePoints,{min:116,median:193,max:198})
  assert.deepEqual(ranges.immediate.lastWriteMs,{min:61,median:61.5,max:93})
  assert.deepEqual(ranges.immediate.p95Ms,{min:0,median:0,max:0})
  assert.equal(ranges.immediate.maxWaitMs.max,1)
  assert.equal(summarizeTrials(trials.slice(0,3)).ranges.frame.writes.median,6)
  const svg = renderStudy(trials)
  assert.equal(svg,file('trials.svg').toString())
  assert.equal((svg.match(/<g transform=/g)||[]).length,12)
  assert.doesNotMatch(svg,/NaN|Infinity|undefined/)
})

test('incomplete trials, mismatched clocks, partial pieces and stale batches fail',()=>{
  const [a,b] = parseTrials(data)
  assert.throws(()=>parseTrials(Buffer.from(JSON.stringify(a.immediate))),/complete trials/)
  assert.throws(()=>parseTrials(Buffer.from('{}\n'.repeat(62))),/complete trials/)
  assert.throws(()=>parseTrials(Buffer.from([0xff])),/UTF-8/)
  assert.throws(()=>summarizeTrials([{...a,frame:b.frame}]),/receipt timeline/)
  assert.throws(()=>summarizeTrials([{...a,immediate:a.frame}]),/immediate write/)
  const commit = committed=>summarizeTrials([{...a,frame:{...a.frame,committed}}])
  assert.throws(()=>commit([[2,1],[100,564]]),/whole pending deltas/)
  assert.throws(()=>commit([[50,4],[100,561]]),/whole pending deltas/)
  for (const seq of [b.frame.received,b.immediate.received,b.immediate.committed]) {
    seq[0][1]++
    seq[1][1]--
  }
  assert.throws(()=>summarizeTrials([a,b]),/piece sizes/)
})

test('summary CLI reads ordinary pairs, omits extra metadata and redacts bad input',()=>{
  const lines = data.toString().trim().split('\n')
  const source = lines.map(line=>JSON.stringify({...JSON.parse(line),secret:'private-text'})).join('\r\n')
  const result = summary(['-','--json'],source)
  assert.equal(result.status,0)
  assert.equal(result.stderr,'')
  assert.deepEqual(JSON.parse(result.stdout),summarizeTrials(parseTrials(data)))
  const chart = summary(['-','--svg'],source)
  assert.equal(chart.status,0)
  assert.equal(chart.stdout,file('trials.svg').toString())
  for (const [args,input] of [[['-'],'private-text\n{}'],[['private-text']], [['-','--private-text'],source]]) {
    const failure = summary(args,input)
    assert.equal(failure.status,2)
    assert.equal(failure.stdout,'')
    assert(!failure.stderr.includes('private-text'))
  }
})
