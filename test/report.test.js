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
