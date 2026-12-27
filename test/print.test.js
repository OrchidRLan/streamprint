import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import metrics from '../shared/metrics.js'
import {dialPeaks,renderDial} from '../shared/print.js'

const root = fileURLToPath(new URL('../',import.meta.url))
const read = name => readFileSync(new URL('../examples/'+name,import.meta.url),'utf8')
const run = (args,input='') => {
  const child = spawnSync(process.execPath, ['print.js',...args],{
    encoding:'utf8',cwd:root,timeout:10000,input
  })
  assert.ifError(child.error)
  return child
}
const analyze = (received,committed) => metrics.analyzePair({version:1,kind:'receipt-commit',received,committed})

test('every gallery print is reproducible from its published timing data', () => {
  for (const [file,name] of [['loopback/server','server'],['loopback/ui','ui'],['ui-batching','batches']]) {
    const result = run(['examples/'+file+'.json'])
    assert.equal(result.status,0)
    assert.equal(result.stderr,'')
    assert.equal(result.stdout,read('prints/'+name+'.svg'))
    assert.match(result.stdout,/width="1080" height="1350"/)
    assert.match(result.stdout,/<desc id="desc">Time runs clockwise/)
    assert.doesNotMatch(result.stdout,/NaN|undefined|Infinity|<script|href=/)
  }
})

test('the paper palette changes only color, including when reading from stdin', () => {
  const result = run(['--paper','-'],read('loopback/ui.json'))
  assert.equal(result.status,0)
  assert.equal(result.stderr,'')
  const night = read('prints/ui.svg')
  assert.notEqual(result.stdout,night)
  const withoutColors = svg => svg.replace(/#[0-9a-f]{6}/gi,'')
  assert.equal(withoutColors(result.stdout),withoutColors(night))
  assert.equal(run(['--paper','--paper','-'],read('loopback/ui.json')).status,2)
})

test('dial sectors include a short peak and exclude the instant it is flushed', () => {
  const pair = analyze([[0,1],[3,4],[11,1],[2880,1]],[[4,5],[20,1],[2880,1]])
  const peaks = Array.from(dialPeaks(pair))
  assert.deepEqual(peaks.slice(0,3),[5,1,0])
  assert.equal(peaks.length,288)
  assert.equal(peaks.filter(Boolean).length,2)
  assert.equal(Math.max(...dialPeaks(pair)),pair.peak)
  const two = analyze([[0,1],[1,1]],[[1,1],[2,1]])
  assert(dialPeaks(two).every(n=>n===1))
})

test('one simultaneous event leaves all sectors clear and gaps unavailable', () => {
  const pair = analyze([[0,1]],[[0,1]])
  assert(dialPeaks(pair).every(n=>n===0))
  const svg = renderDial(pair)
  assert.equal(svg.match(/>n\/a</g).length,2)
  assert.match(svg,/1 CODE POINT</)
  assert.doesNotMatch(svg,/NaN|undefined|Infinity/)
})

test('maximum-size input still draws a bounded sample and exact peak', () => {
  const events = Array.from({length:50000},(_,i)=>[i,10000000])
  const pair = analyze(events,events.map(([t,n])=>[t+86350001,n]))
  const svg = renderDial(pair)
  assert.match(svg,/128 OF 500,000,000,000 CODE POINTS/)
  assert.match(svg,/Peak backlog 500,000,000,000 code points/)
  assert.equal(Math.max(...dialPeaks(pair)),500000000000)
  assert.equal(svg.match(/<circle /g).length,256)
  assert(Buffer.byteLength(svg)<180000)
  assert.doesNotMatch(svg,/NaN|undefined|Infinity/)
})

test('the print ignores arbitrary metadata and never invents a pair from one stream', () => {
  const input = JSON.parse(read('loopback/ui.json'))
  input.note = 'private <script>alert(1)</script>'
  const {stdout,status} = run(['-'],JSON.stringify(input))
  assert.equal(status,0)
  assert.equal(stdout,read('prints/ui.svg'))
  for (const [args,data] of [
    [['-'],'{"version":1,"events":[[12,4]],"extra":"private"}'],
    [['-'],'{"private":'],
    [['private.json'],''],
    [['private','extra'],'']
  ]) {
    const failure = run(args,data)
    assert.equal(failure.status,2)
    assert.equal(failure.stdout,'')
    assert(failure.stderr.length && !failure.stderr.includes('private'))
  }
})

test('a full-duration wait travels clockwise around the dial without cutting across the center', () => {
  const svg = renderDial(analyze([[0,1]],[[1000,1]]))
  const path = svg.match(/<path d="([^"]+)" stroke="url\(#thread\)"/)[1]
  const values = path.match(/-?\d+(?:\.\d+)?/g).map(Number)
  let [x,y] = values
  let angle = Math.atan2(y,x), sweep = 0, radius = Math.hypot(x,y)
  assert(Math.abs(radius-348) < .01)
  for (let i=2; i<values.length; i+=6) {
    const [cx,cy,dx,dy,ex,ey] = values.slice(i,i+6)
    for (let j=1; j<=8; j++) {
      const t=j/8, s=1-t
      const at = (a,b,c,d) => s**3*a+3*s*s*t*b+3*s*t*t*c+t**3*d
      const px = at(x,cx,dx,ex), py = at(y,cy,dy,ey)
      const next = Math.atan2(py,px)
      const turn = Math.atan2(Math.sin(next-angle),Math.cos(next-angle))
      assert(turn >= 0)
      assert(Math.hypot(px,py) < radius)
      sweep += turn
      angle = next
      radius = Math.hypot(px,py)
    }
    x=ex
    y=ey
  }
  assert(Math.abs(radius-125) < .01)
  assert(Math.abs(sweep-1.8*Math.PI) < .0001)
})
