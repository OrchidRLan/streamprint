import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const load = name => readFileSync(new URL('../'+name+'.js', import.meta.url), 'utf8')
const {createStreamprint, analyzePair} = runInNewContext(
  load('recorder') + '\n' + load('metrics') + '\n;({createStreamprint, analyzePair})')
const pair = (received, committed) => ({version:1,kind:'receipt-commit',received,committed})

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
    assert.equal(stats.p95,delays[37])
    assert.equal(stats.max,delays.at(-1))
    let peak = 0
    for (let t=0; t<=shown; t++) {
      const backlog = receive.filter((r,i) => r<=t && commit[i]>t).length
      assert.equal(stats.backlogAt(t),backlog)
      peak = Math.max(peak,backlog)
    }
    assert.equal(stats.peak,peak)
    assert.equal(stats.backlogAt(stats.at),peak)
  }
})

test('memory use follows event count, even for a 500 billion code point trace', () => {
  const events = Array.from({length:50000}, (_,i) => [i,10000000])
  const stats = analyzePair(pair(events,events.map(([t,n]) => [t+50000,n])))
  assert.equal(stats.peak,500000000000)
  assert.equal(stats.p95,50000)
})

test('documented example stays reproducible across receipt and commit boundaries', () => {
  const pair = JSON.parse(readFileSync(new URL('../examples/paired.json',import.meta.url)))
  const stats = analyzePair(pair)
  assert.deepEqual([stats.peak,stats.at,stats.p95,stats.max],[5,160,120,120])
  assert.deepEqual([159,160,200,240,280].map(stats.backlogAt),[2,5,1,2,0])
})
