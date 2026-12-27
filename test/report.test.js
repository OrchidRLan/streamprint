import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'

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
    '--max-first-ms','30','--max-first-commit-ms','384','--max-gap-ms=33','--max-commit-gap-ms','388',
    '--max-ui-p95-ms','352','--max-ui-wait-ms','357'])
  assert.equal(status,0)
  const result = JSON.parse(stdout)
  assert.equal(result.status,'pass')
  assert.equal(result.checks.length,6)
  assert(result.checks.every(c => c.actualMs === c.limitMs && c.status === 'pass'))
  assert.deepEqual(result.firstWrite,{receiptMs:30,waitMs:354,commitMs:384})
  assert.deepEqual(result.ui, {p95Ms:352,maxMs:357,peakCodePoints:12,peakAtMs:383,nonemptyMs:2437})
})

test('startup can exceed a budget even when every receipt, gap and wait check passes', () => {
  const pair = JSON.stringify({version:1,kind:'receipt-commit',
    received:[[80,1],[150,150],[200,50]],committed:[[150,151],[200,50]]})
  const {status,stdout} = run(['-','--json','--at-ms','100','--max-first-ms','100',
    '--max-first-commit-ms','100','--max-gap-ms','100','--max-commit-gap-ms','100',
    '--max-ui-p95-ms','100','--max-ui-wait-ms','100'],pair)
  assert.equal(status,1)
  const report = JSON.parse(stdout)
  assert.deepEqual(report.firstWrite,{receiptMs:80,waitMs:70,commitMs:150})
  assert.equal(report.at.committed.chunks,0)
  assert.equal(report.at.oldestWaitMs,20)
  assert.equal(report.ui.p95Ms,0)
  assert.deepEqual(report.checks.filter(c=>c.status !== 'pass'),[
    {name:'max-first-commit-ms',limitMs:100,actualMs:150,status:'fail'}
  ])
  assert.match(run(['-'],pair).stdout,/First DOM write at 150 ms · 80 ms to first receipt \+ 70 ms in the app/)
})

test('first write is measurable for a lone write at zero and unavailable for receipt-only traces', () => {
  const args = ['-','--json','--max-first-commit-ms','0']
  const zero = run(args,JSON.stringify({version:1,kind:'receipt-commit',received:[[0,1]],committed:[[0,1]]}))
  assert.equal(zero.status,0)
  assert.deepEqual(JSON.parse(zero.stdout).firstWrite,{receiptMs:0,waitMs:0,commitMs:0})
  const missing = run(args,single)
  assert.equal(missing.status,2)
  const report = JSON.parse(missing.stdout)
  assert(!('firstWrite' in report))
  assert.deepEqual(report.checks,[{name:'max-first-commit-ms',limitMs:0,actualMs:null,status:'unavailable'}])
})

test('a first-write failure can be replayed from Markdown with a pre-write snapshot', () => {
  const input = readFileSync(root+'examples/ui-batching.json','utf8')
  const result = run(['-','--markdown','--max-first-commit-ms=0200','--at-ms','200'],input)
  assert.equal(result.status,1)
  assert.match(result.stdout,/First DOM write at \*\*384 ms\*\* · 30 ms to first receipt \+ 354 ms in the app/)
  assert.match(result.stdout,/Waiting · 6 code points · oldest wait 170 ms/)
  const flags = result.stdout.match(/node report\.js trace\.json (.+)/)[1].split(' ')
  assert.deepEqual(flags,['--markdown','--at-ms','200','--max-first-commit-ms','200'])
  assert.equal(run(['-',...flags],input).stdout,result.stdout)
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
    [['-','--markdown'],'{"private-input":'],
    [['-','--markdown','--json'],single],
    [['-','--markdown','--max-ui-wait-ms=private-input'],single],
    [['-','--markdown','--max-first-commit-ms=private-input'],single],
    [['-','--max-first-commit-ms','0','--max-first-commit-ms','1'],single],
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
  assert.deepEqual(server.domGap,{startMs:407,endMs:1255,durationMs:848,
    waitingAtStartCodePoints:0,receivedInsideCodePoints:0,receivedAtEndCodePoints:25,nonemptyMs:0})
  const ui = at812('ui')
  assert.deepEqual(ui.at,{
    timeMs:812,
    received:{chunks:24,codePoints:24,lastMs:810},
    committed:{chunks:12,codePoints:12,lastMs:406},
    waitingCodePoints:12,oldestWaitMs:372
  })
  assert.deepEqual(ui.checks.map(c=>c.status),['pass','fail'])
  assert.deepEqual(ui.domGap,{startMs:406,endMs:1252,durationMs:846,
    waitingAtStartCodePoints:0,receivedInsideCodePoints:24,receivedAtEndCodePoints:1,nonemptyMs:812})
})

test('DOM gap uses the first tie, includes the remaining queue and separates both endpoint bursts', () => {
  const input = JSON.stringify({version:1,kind:'receipt-commit',received:[[0,2],[0,3],[9,5],[10,2],[10,3]],
    committed:[[0,1],[0,2],[10,4],[10,1],[20,7]]})
  const result = run(['-','--json'],input)
  assert.equal(result.status,0)
  assert.deepEqual(JSON.parse(result.stdout).domGap,{startMs:0,endMs:10,durationMs:10,
    waitingAtStartCodePoints:2,receivedInsideCodePoints:5,receivedAtEndCodePoints:5,nonemptyMs:10})
  const prior = run(['examples/paired.json'])
  assert.match(prior.stdout,/text waiting for 80 ms of 80 ms/)
  assert.match(prior.stdout,/1 waiting at start · 1 received inside · 0 received at end/)
})

test('no positive DOM gap can mean a single write or several simultaneous writes', () => {
  for (const [committed,expected] of [[[[10,2]],null],[[[10,1],[10,1]],0]]) {
    const input = JSON.stringify({version:1,kind:'receipt-commit',received:[[0,2]],committed})
    const report = JSON.parse(run(['-','--json'],input).stdout)
    assert.equal(report.domGap,null)
    assert.equal(report.committed.maxGapMs,expected)
    assert.doesNotMatch(run(['-','--markdown'],input).stdout,/between DOM writes/)
  }
})

test('Markdown issue report reproduces an intentional failure without including the original path', () => {
  const file = 'examples/loopback/ui.json'
  const result = run([file,'--markdown','--max-ui-p95-ms=0200','--at-ms','812','--max-gap-ms','200'])
  assert.equal(result.status,1)
  assert.equal(result.stderr,'')
  assert.equal(result.stdout,readFileSync(new URL('../examples/loopback/ui-report.md',import.meta.url),'utf8'))
  assert(!result.stdout.includes(file))
  const flags = result.stdout.match(/node report\.js trace\.json (.+)/)[1].split(' ')
  const replay = run(['-',...flags],readFileSync(root+file,'utf8'))
  assert.equal(replay.status,1)
  assert.equal(replay.stdout,result.stdout)
})

test('Markdown shows unavailable checks and an empty snapshot without inventing a DOM track', () => {
  const result = run(['-','--markdown','--at-ms','0','--max-first-ms','60','--max-ui-wait-ms','20'],single)
  assert.equal(result.status,2)
  assert.match(result.stdout,/Checks · UNAVAILABLE/)
  assert.match(result.stdout,/\| Receipt \| 0 \| 0 \| n\/a \|/)
  assert.match(result.stdout,/\| 60 ms \| 80 ms \| FAIL \|/)
  assert.match(result.stdout,/\| 20 ms \| n\/a \| UNAVAILABLE \|/)
  assert.doesNotMatch(result.stdout,/DOM|private-input|\[80,3\]/)
})

test('Markdown output stays compact with 50,000 events per track and large counts', () => {
  const received = Array.from({length:50000},(_,i) => [i,10000000])
  const input = JSON.stringify({version:1,kind:'receipt-commit',received,metadata:'private-input',
    committed:received.map(([t,n]) => [t+50000,n])})
  const result = run(['-','--markdown','--at-ms','49999','--max-commit-gap-ms','1'],input)
  assert.equal(result.status,0)
  assert(result.stdout.length < 2000)
  assert.match(result.stdout,/Waiting · 500000000000 code points · oldest wait 49999 ms/)
  assert.match(result.stdout,/Checks · PASS/)
  assert.doesNotMatch(result.stdout,/private-input|\[0,10000000\]/)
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
