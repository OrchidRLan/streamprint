import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {parseSamples,summarizeSamples} from '../tools/soak/samples.js'
import {plotSamples} from '../tools/soak/plot.js'

const sample = (t,a=26,b=1032) => [t,[120,603,a],[120,603,b]]
const lines = rows => rows.map(row=>JSON.stringify(row)).join('\n')+'\n'
const parse = text => parseSamples(Buffer.from(text))
const raw = (rows,epoch=Date.UTC(2024,1,29)) =>
  rows.map(([offset,...pair])=>new Date(epoch+offset).toISOString()+' '+JSON.stringify(pair)+'\r\n').join('')
const run = (input,...args) => {
  const p = spawnSync(process.execPath,['tools/soak.js','-',...args],{
    cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8',input,timeout:10000
  })
  assert.ifError(p.error)
  return p
}

test('check logs and relative samples agree, including across midnight',()=>{
  const rows = [sample(0),sample(15025,28,1029),sample(30229,29,1033)]
  const input = raw(rows,Date.UTC(2024,1,29,23,59,59))
  assert.deepEqual(parse(input),rows)
  assert.deepEqual(parse(lines(rows).trim()),rows)
  const portable = run(input,'--relative')
  assert.equal(portable.status,0)
  assert.equal(portable.stderr,'')
  assert.equal(portable.stdout,lines(rows))
  for (const args of [[],['--json'],['--svg']]) {
    const result = run(input,...args)
    assert.equal(result.status,0)
    assert.doesNotMatch(result.stdout,/2024|T23:59/)
    assert.equal(result.stdout,run(portable.stdout,...args).stdout)
  }
})

test('gap percentiles use nearest rank over maxima, and tied maxima retain the first run',()=>{
  const rows = Array.from({length:100},(_,i)=>sample(i*10,i,1050-i))
  rows[0][2][2] = 1049
  const summary = summarizeSamples(rows)
  assert.deepEqual(summary.steadyGapMs,{min:0,p50:49,p95:94,p99:98,max:99,firstMaxRun:100})
  assert.deepEqual(summary.bufferedGapMs,{min:951,p50:1000,p95:1045,p99:1049,max:1049,firstMaxRun:1})
  assert.deepEqual(summary.breaks,[])
  assert.equal(summary.spanMs,990)
})

test('mark only completion intervals above twice the median, including two close breaks',()=>{
  const rows = [0,10,20,30,50,80,90,150,160].map(t=>sample(t))
  const stats = summarizeSamples(rows)
  assert.equal(stats.medianIntervalMs,10)
  assert.deepEqual(stats.breaks,[{afterRun:5,intervalMs:30},{afterRun:7,intervalMs:60}])
  const svg = plotSamples(rows,stats)
  assert.match(svg,/2 long intervals between checks/)
  assert.match(svg,/after #5 \(30 ms\)/)
  assert.match(svg,/after #7 \(60 ms\)/)
  assert.equal(svg.match(/height="150" fill="url/g).length,4)
  // 9 points in each track. The first and final timestamps share the clock.
  assert.equal(svg.match(/h\.01/g).length,rows.length*2)
  assert.equal(svg.match(/M322\.00 /g).length,2)
  assert.equal(svg.match(/M1100\.00 /g).length,2)
  assert.equal(summarizeSamples([0,1,3,6,10].map(t=>sample(t))).medianIntervalMs,2.5)
})

test('a short series has insufficient evidence for a cadence warning',()=>{
  for(const size of [1,2,3]){
    const rows = [0,10,100000].slice(0,size).map(t=>sample(t))
    const stats = summarizeSamples(rows)
    assert.equal(stats.breaks,null)
    if (size===1) assert.equal(stats.medianIntervalMs,null)
    const svg = plotSamples(rows,stats)
    assert.doesNotMatch(svg,/NaN|Infinity|undefined/)
    assert.match(svg,/Need 4 pairs/)
  }
})

test('an inclusive trial budget counts prospective failures without failing the summary',()=>{
  const input = lines([sample(0,0,850),sample(10,50,860),sample(20,51,870)])
  const result = run(input,'--json','--try-gap-ms','50')
  assert.equal(result.status,0)
  assert.deepEqual(JSON.parse(result.stdout).trialLimit,{limitMs:50,steadyOver:1,bufferedOver:3})
  assert.match(run(input,'--try-gap-ms=850').stdout,/Over 850 ms · steady 0\/3 · held 2\/3/)
  const svg = run(input,'--try-gap-ms','0','--svg')
  assert.match(svg.stdout,/Over 0 ms +· +Steady 2 \/ 3 +· +Held 3 \/ 3/)
  assert.equal(svg.stdout.match(/stroke-dasharray="9 5"/g).length,2) // steady and key
  for(const args of [['--try-gap-ms=0.1'],['--try-gap-ms','private-value'],['--try-gap-ms=86400001'],
    ['--try-gap-ms=10','--try-gap-ms=20'],['--relative','--try-gap-ms=30']]){
    const bad = run(input,...args)
    assert.equal(bad.status,2)
    assert.equal(bad.stdout,'')
    assert(!bad.stderr.includes('private-value'))
  }
})

test('never filter out failed checks or echo timestamps, paths or private values on errors',()=>{
  const good = raw([sample(0)])
  for(const input of [good+'FAIL private-value\n',good+'private-value',good+raw([sample(0,24,849)]),
    good.replace('603','602'),good.replace('120','119'),Buffer.from([0xff])]){
    const result = run(input,'--relative')
    assert.equal(result.status,2)
    assert.equal(result.stdout,'')
    assert.doesNotMatch(result.stderr,/private-value|2024/)
  }
  assert.equal(run(good,'--json','--svg').status,2)
  assert.equal(run(good,'--private-value').status,2)
})

test('reject malformed, mixed, unordered, overlong or implausible rows',()=>{
  const good = raw([sample(0)])
  for(const input of ['',good+'\n',good+good,good.replace('02-29','02-30'),good+lines([sample(1)]),
    lines([sample(1)]),lines([sample(0),sample(10),sample(5)]),lines([sample(0),sample(0)]),
    lines([sample(0),sample(0.5)]),lines([sample(0),sample(1e20)]),lines([sample(0,-1)]),
    lines([sample(0,0.2)]),lines([sample(0,1,86400001)]),lines([sample(0,1,849)]),
    lines([[...sample(0),'private-value']]),good.replace('603,26','603,"26"'),
    good.replace('603,26','603,26,9'),good.replace('[[','['+' '.repeat(512)+'['),
    lines(Array.from({length:10001},(_,i)=>sample(i)))])
    assert.throws(()=>parse(input))
  assert.equal(parse(lines([sample(0,0,850)])).length,1)
})

test('published observations reproduce the threshold counts, collection breaks and SVG',()=>{
  const fixture = name => readFileSync(new URL('../examples/soak/'+name,import.meta.url),'utf8')
  const observations = fixture('pairs.ndjson')
  const rows = parse(observations)
  assert.equal(rows.length,1000)
  assert.equal(lines(rows),observations)
  const stats = summarizeSamples(rows,50)
  assert.deepEqual(stats.trialLimit,{limitMs:50,steadyOver:2,bufferedOver:1000})
  assert.deepEqual(summarizeSamples(rows,200).trialLimit,{limitMs:200,steadyOver:0,bufferedOver:1000})
  assert.deepEqual(rows.flatMap(([,a],i)=>a[2]>50 ? [[i+1,a[2]]] : []),[[417,87],[807,70]])
  assert.equal(stats.medianIntervalMs,15144)
  assert.deepEqual(stats.breaks,[{afterRun:719,intervalMs:315058},{afterRun:722,intervalMs:625690}])
  assert.deepEqual(stats.steadyGapMs,{min:26,p50:27,p95:28,p99:29,max:87,firstMaxRun:417})
  assert.deepEqual(stats.bufferedGapMs,{min:1029,p50:1032,p95:1034,p99:1034,max:1035,firstMaxRun:328})
  const svg = run(observations,'--try-gap-ms','50','--svg')
  assert.equal(svg.status,0)
  assert.equal(svg.stdout,fixture('gaps.svg'))
})
