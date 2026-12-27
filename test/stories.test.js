import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {existsSync,readFileSync} from 'node:fs'
import metrics from '../shared/metrics.js'
import {renderDial} from '../shared/print.js'
import {directory,expected,files,loadStories,steps,verify} from '../tools/stories/model.js'

const read = name => readFileSync(new URL('../examples/stories/'+name,import.meta.url),'utf8')

test('the model lab rejects wrong sizes and full-length invalid weights before decoding', () => {
  for (const file of files) {
    assert.throws(()=>verify(Buffer.alloc(1),file),/Unexpected file contents/)
    assert.throws(()=>verify(Buffer.alloc(file[1]),file),/Unexpected file contents/)
  }
})

test('both DOM policies saw the same model deltas, including simultaneous arrivals', () => {
  const [immediate,frame] = ['immediate','frame'].map(name => {
    const data = JSON.parse(read(name+'.json'))
    assert.deepEqual(Object.keys(data).sort(),['committed','kind','received','version'])
    return metrics.analyzePair(data)
  })
  assert.deepEqual(immediate.traces[0].events,frame.traces[0].events)
  const [input,writes] = frame.traces
  assert.equal(input.events.length,256)
  assert.equal(input.total,565)
  assert.equal(new Set(input.events.map(e=>e[0])).size,89)
  assert.deepEqual([immediate.traces[1].events.length,immediate.p95],[256,0])
  assert.deepEqual([writes.events.length,frame.p95,frame.max,frame.peak],[6,15,18,116])
  const at = frame.snapshot(50)
  assert.deepEqual([at.received.chunks,at.received.codePoints,at.committed.codePoints,at.waitingCodePoints],[147,358,332,26])
  assert.equal(immediate.snapshot(50).waitingCodePoints,0)
  assert.equal(renderDial(frame),read('frame.svg'))
})

test('local greedy decoding matches the model author’s reference on two independent runs', async t => {
  if (!files.some(([name])=>existsSync(new URL(name,directory)))) {
    return t.skip('Optional model data absent. Run node tools/stories/get-model.js to enable.')
  }
  const decode = await loadStories()
  for (let i=0; i<2; i++) {
    const deltas = [...decode()]
    assert.equal(deltas.length,steps)
    const text = deltas.join('')
    assert.equal(Array.from(text).length,565)
    assert.equal(createHash('sha256').update(text).digest('hex'),expected)
  }
})
