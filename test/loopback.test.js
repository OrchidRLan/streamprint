import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import metrics from '../shared/metrics.js'
import {createWriteRecorder} from '../server-writes.js'
import {capture} from '../protocol.js'
import {emitMessages} from '../tools/messages-fixture.js'
import {compareStreams} from '../tools/loopback-print.js'

const fixture = file => readFileSync(new URL('../examples/loopback/'+file,import.meta.url),'utf8')
const pairs = Object.fromEntries(['steady','server','ui'].map(name => [name,JSON.parse(fixture(name+'.json'))]))

test('loopback help and invalid options exit before opening a browser or importing optional packages', () => {
  const run = args=>spawnSync(process.execPath,['tools/loopback.js',...args],{
    cwd:new URL('../',import.meta.url),encoding:'utf8',timeout:5000
  })
  const help = run(['--help'])
  assert.equal(help.status,0)
  assert.match(help.stdout,/Usage:.*--messages.*--stages.*--check/)
  assert.equal(help.stderr,'')
  for (const args of [['--response','--check'],['--messages','--chek'],['--ai-sdk','--messages'],
    ['--stages','--stages'],['--responses','--messages'],['--help','--check'],['private-input']]) {
    const result = run(args)
    assert.equal(result.status,2)
    assert.equal(result.stdout,'')
    assert.equal(result.stderr,help.stdout)
  }
})

test('Messages records one server mark per visible write even when it contains multiple SSE deltas', async () => {
  const chunks = []
  const res = {
    writeHead(){},
    write(data){chunks.push(data)},
    end(data){chunks.push(data)}
  }
  const writer = createWriteRecorder(()=>chunks.length)
  await emitMessages(res,[['A'],['雨','🚋'],['B']],{writer})
  const writes = writer.finish()
  const visible = chunks.flatMap((chunk,i)=>chunk.includes('"text_delta"')?[i+1]:[])
  assert.deepEqual(writes.events,[[visible[0],1],[visible[1],2],[visible[2],1]])
  const received = await capture(new Response(chunks.join('')).body,'messages')
  assert.deepEqual(received.events.map(([,count])=>count),[1,1,1,1])
  assert.doesNotMatch(JSON.stringify({writes,received}),/PRIVATE_|雨|🚋/)
})

test('the public comparison is reproducible from three timing-only recordings', () => {
  for (const pair of Object.values(pairs)) {
    assert.deepEqual(Object.keys(pair).sort(), ['committed','kind','received','version'])
    const {traces} = metrics.analyzePair(pair)
    assert.equal(traces[0].total,48)
    assert.equal(traces[1].total,48)
  }
  const svg = compareStreams(pairs)
  assert.equal(svg,fixture('comparison.svg'))
  assert(!svg.includes('NaN'))
  assert(!svg.includes('undefined'))
})

test('similar DOM stalls in recorded runs have different receipt gaps and waits', () => {
  const server = metrics.analyzePair(pairs.server)
  const ui = metrics.analyzePair(pairs.ui)
  assert.deepEqual([server.traces[0].gap, server.traces[1].gap, server.p95], [848,848,0])
  assert.equal(pairs.server.received.filter(([t])=>t===1255).length,25)
  assert.deepEqual([ui.traces[0].gap, ui.traces[1].gap, ui.p95], [35,846,747])
  assert.equal(ui.backlogAt(829),12)
  assert.equal(server.backlogAt(829),0)
})

test('the 48-delta illustration rejects unrelated and oversized fixtures', () => {
  const invalid = {version:1,kind:'receipt-commit',received:[[0,10000000]],committed:[[0,10000000]]}
  assert.throws(()=>compareStreams({...pairs,steady:invalid}), /48-delta/)
})
