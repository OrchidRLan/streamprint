import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const run = (args, input = '') => {
  const child = spawnSync(process.execPath, ['report.js', ...args], {
    cwd:root, input, encoding:'utf8', timeout:10000
  })
  assert.ifError(child.error)
  return child
}
const single = JSON.stringify({version:1,events:[[80,3],[100,2],[450,1]],extra:'private-input'})

test('stdin emits a summary without raw arrivals, text or input metadata', () => {
  const {status,stdout,stderr} = run(['-','--json'],single)
  assert.equal(status,0)
  assert.equal(stderr,'')
  assert.deepEqual(JSON.parse(stdout),{
    version:1, kind:'single', status:'unchecked', checks:[],
    received:{chunks:3,codePoints:6,firstMs:80,lastMs:450,maxGapMs:350,gapStartMs:100}
  })
})

test('limits are inclusive and the receipt and commit gaps are independent', () => {
  const {status,stdout} = run(['examples/ui-batching.json','--json',
    '--max-first-ms','30','--max-gap-ms=33','--max-commit-gap-ms','388',
    '--max-ui-p95-ms','352','--max-ui-wait-ms','357'])
  assert.equal(status,0)
  const result = JSON.parse(stdout)
  assert.equal(result.status,'pass')
  assert.equal(result.checks.length,5)
  assert(result.checks.every(c => c.actualMs === c.limitMs && c.status === 'pass'))
  assert.deepEqual(result.ui, {p95Ms:352,maxMs:357,peakCodePoints:12,peakAtMs:383,nonemptyMs:2437})
})

test('report all violations together and keep JSON on stdout for CI', () => {
  const {status,stdout,stderr} = run(['examples/ui-batching.json','--json',
    '--max-gap-ms','50','--max-commit-gap-ms','300','--max-ui-p95-ms','300'])
  assert.equal(status,1)
  assert.equal(stderr,'')
  const result = JSON.parse(stdout)
  assert.equal(result.status,'fail')
  assert.deepEqual(result.checks.map(c=>c.status),['pass','fail','fail'])
})

test('a missing metric is never treated as a zero or a pass', () => {
  const {status,stdout} = run(['-','--json','--max-first-ms','0','--max-gap-ms','10','--max-ui-p95-ms','1'],
    '{"version":1,"events":[[1,7]]}')
  const result = JSON.parse(stdout)
  assert.equal(status,2)
  assert.equal(result.status,'unavailable')
  assert.deepEqual(result.checks.map(c=>c.actualMs),[1,null,null])
  assert.deepEqual(result.checks.map(c=>c.status),['fail','unavailable','unavailable'])
})

test('simultaneous arrivals have a measurable zero gap', () => {
  const {status,stdout} = run(['-','--max-gap-ms','0'],'{"version":1,"events":[[0,1],[0,1]]}')
  assert.equal(status,0)
  assert.match(stdout,/PASS  --max-gap-ms 0 · observed 0 ms/)
})

test('malformed input, invalid limits and missing files never echo private values', () => {
  for (const [args, input] of [
    [['private-input.json']],
    [['-','--json'],'{"private-input":'],
    [['-'],Buffer.from([0xff])],
    [['-'],'{"version":1,"events":[["private-input",1]]}'],
    [['-','--max-gap-ms','-1'],single],
    [['-','--max-first-ms=1.5'],single],
    [['-','--max-first-ms','0','--max-first-ms','1'],single],
    [['-','--unknown=private-input'],single],
    [['-','--max-first-ms','private-input'],single],
    [['-','--max-first-ms','99999999999999999'],single],
    [['-','private-input'],single]
  ]) {
    const {status,stdout,stderr} = run(args,input)
    assert.equal(status,2)
    assert.equal(stdout,'')
    assert(stderr.length > 0)
    assert(!stderr.includes('private-input'))
  }
})

test('enforce byte limits when reading from a pipe', () => {
  const largeSingle = run(['-'],single.padEnd(2000001))
  assert.equal(largeSingle.status,2)
  assert.match(largeSingle.stderr,/2 MB/)
  const tooLarge = run(['-'],single.padEnd(4000001))
  assert.equal(tooLarge.status,2)
  assert.match(tooLarge.stderr,/4 MB/)
})

test('the 812 ms snapshot distinguishes two pauses and leaves full-trace checks intact', () => {
  const at812 = name => {
    const result = run(['examples/loopback/'+name+'.json','--json','--at-ms','812',
      '--max-gap-ms','200','--max-ui-p95-ms','200'])
    assert.equal(result.status,1)
    return JSON.parse(result.stdout)
  }
  const server = at812('server')
  assert.deepEqual(server.at,{
    timeMs:812,
    received:{chunks:12,codePoints:12,lastMs:407},
    committed:{chunks:12,codePoints:12,lastMs:407},
    waitingCodePoints:0,oldestWaitMs:null
  })
  assert.deepEqual(server.checks.map(c=>c.status),['fail','pass'])
  const ui = at812('ui')
  assert.deepEqual(ui.at,{
    timeMs:812,
    received:{chunks:24,codePoints:24,lastMs:810},
    committed:{chunks:12,codePoints:12,lastMs:406},
    waitingCodePoints:12,oldestWaitMs:372
  })
  assert.deepEqual(ui.checks.map(c=>c.status),['pass','fail'])
})

test('snapshot before text and at the last instant includes every simultaneous event', () => {
  const input = JSON.stringify({version:1,kind:'receipt-commit',received:[[1,2],[1,1]],
    committed:[[1,1],[2,1],[2,1]]})
  const at = time => JSON.parse(run(['-','--at-ms='+time,'--json'],input).stdout).at
  assert.deepEqual(at(0).received,{chunks:0,codePoints:0,lastMs:null})
  assert.equal(at(0).oldestWaitMs,null)
  assert.deepEqual(at(1),{timeMs:1,received:{chunks:2,codePoints:3,lastMs:1},
    committed:{chunks:1,codePoints:1,lastMs:1},waitingCodePoints:2,oldestWaitMs:0})
  assert.deepEqual(at(2).committed,{chunks:3,codePoints:3,lastMs:2})
  assert.equal(at(2).waitingCodePoints,0)
  assert.equal(at(2).oldestWaitMs,null)
})

test('snapshot finds the oldest uncommitted code point inside a partially committed chunk', () => {
  const result = run(['examples/paired.json','--at-ms','200'])
  assert.equal(result.status,0)
  assert.match(result.stdout,/At 200 ms/)
  assert.match(result.stdout,/Committed +1 chunk · 4 code points · last 200 ms/)
  assert.match(result.stdout,/Waiting +1 code point · oldest wait 40 ms/)
})

test('single-trace snapshots omit UI statistics and user-supplied metadata', () => {
  const result = run(['-','--at-ms','100','--json'],single)
  assert.equal(result.status,0)
  assert(!result.stdout.includes('private'))
  assert.deepEqual(JSON.parse(result.stdout).at,{
    timeMs:100,received:{chunks:2,codePoints:5,lastMs:100}
  })
})

test('a snapshot needs one whole millisecond inside the recording', () => {
  for (const args of [['--at-ms','0','--at-ms','1'],['--at-ms','451'],['--at-ms=-1'],
    ['--at-ms=0.1'],['--at-ms=private-input']]) {
    const result = run(['-','--json',...args],single)
    assert.equal(result.status,2)
    assert.equal(result.stdout,'')
    assert(!result.stderr.includes('private-input'))
  }
})
