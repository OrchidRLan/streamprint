import {test} from 'node:test'
import assert from 'node:assert/strict'
import {capture, captureUIMessage} from '../protocol.js'

const headers = {'Content-Type':'Text/Event-Stream; charset=utf-8', 'X-Vercel-AI-UI-Message-Stream':'v1'}
const part = (type, id = 'a', data = {}) => 'data: '+JSON.stringify({type,id,...data})+'\n\n'
const start = part('text-start')
const delta = part('text-delta','a',{delta:'雨🌧'})
const end = part('text-end')
const done = 'data: [DONE]\n\n'
const response = raw => new Response(raw, {headers})
const read = raw => captureUIMessage(response(raw))

function* splits(raw) {
  const bytes = new TextEncoder().encode(raw)
  for (let i=1; i<bytes.length; i++) {
    yield new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0,i))
        controller.enqueue(bytes.slice(i))
        controller.close()
      }
    })
  }
}

test('UI v1 works at every UTF-8 split without optional message start and finish', async () => {
  for (const stream of splits(start+delta+end+done)) {
    const result = await read(stream)
    assert.deepEqual(result.events.map(pair => pair[1]),[2])
  }
})

test('UI finish can omit a reason or report a tool handoff, stop or other outcome', async () => {
  for (const finishReason of [undefined,'stop','tool-calls','other']) {
    const raw = start+delta+end+part('finish','private',{finishReason})
    assert.deepEqual((await read(raw+done)).events.map(pair=>pair[1]),[2])
    await assert.rejects(read(raw),/completion marker/)
  }
  // A merged stream may emit another completed step before [DONE].
  const step = start+delta+end+part('finish','a',{finishReason:'tool-calls'})
  assert.deepEqual((await read(step+start+delta+end+done)).events.map(pair=>pair[1]),[2,2])
  await assert.rejects(read(step+part('finish','a',{finishReason:'length'})+done),/did not complete/)
})

test('malformed UI finish reasons invalidate provisional text without echoing untrusted fields', async () => {
  for (const finishReason of [null,'','private','stop ','constructor',false,1,['stop'],{unified:'stop'}]) {
    const raw = start+delta+end+part('finish','private',{finishReason})+done
    await assert.rejects(read(raw),{message:'Malformed UI finish reason'})
  }
})

test('a provider-shaped cutoff in a UI finish part fails at every UTF-8 split', async () => {
  const finish = part('finish','private',{finishReason:{unified:'length',raw:'private'}})
  for (const stream of splits(start+delta+end+finish+done)) {
    const seen = []
    await assert.rejects(captureUIMessage(response(stream),undefined,text=>seen.push(text)),
      {message:'Malformed UI finish reason'})
    assert.deepEqual(seen,['雨🌧'])
  }
})

test('UI text follows arrival order across steps and interleaved IDs, skipping non-text events', async () => {
  const raw = [
    part('start'),part('start-step'),part('reasoning-delta','r',{delta:'hidden'}),
    start,part('text-start','__proto__'),delta,part('text-delta','__proto__',{delta:'hello'}),
    part('tool-input-delta','x',{inputTextDelta:'hidden'}),part('data-weather','w',{data:'hidden'}),
    part('text-end','__proto__'),end,part('finish-step'),part('start-step'),
    start,part('text-delta','a',{delta:''}),delta,end,part('finish-step'),
    part('finish','a',{finishReason:'stop'}),done
  ].join('')
  const seen = []
  const result = await captureUIMessage(response(raw),undefined, text => seen.push(text))
  assert.deepEqual(seen,['雨🌧','hello','雨🌧'])
  assert.deepEqual(result.events.map(pair => pair[1]),[2,5,2])
  assert(!/hello|hidden|雨|__proto__/.test(JSON.stringify(result)))
  const direct = await capture(response(raw).body, 'ai-sdk')
  assert.deepEqual(direct.events.map(pair => pair[1]),[2,5,2])
})

test('UI stream errors, resets and truncation invalidate provisional output without leaking it', async () => {
  const failures = [
    part('abort','private',{reason:'private'}),part('error','private',{errorText:'private'}),
    part('reset-step','private'), ...['error','interrupted','length','content-filter'].map(
      finishReason => part('finish','private',{finishReason}))
  ]
  for (const failure of failures) {
    await assert.rejects(read(start+delta+end+failure+done), /^(Error: )?UI (message did not complete|step resets require a new recording)$/)
  }
  await assert.rejects(read(start+delta+end+part('finish')),/completion marker/)
  await assert.rejects(read(start+end+done),/No visible text/)
})

test('UI text parts must be balanced, bounded and carry string deltas', async () => {
  await assert.rejects(read(delta+end+done),/Missing UI text part start/)
  await assert.rejects(read(start+delta+end+end+done),/Missing UI text part start/)
  await assert.rejects(read(start+start+delta+end+done),/Duplicate UI text part/)
  await assert.rejects(read(start+delta+done),/Unclosed UI text part/)
  await assert.rejects(read(part('text-start',123)),/Invalid UI text part ID/)
  await assert.rejects(read(part('text-start','x'.repeat(1025))),/Invalid UI text part ID/)
  await assert.rejects(read(start+part('text-delta','a',{delta:42})+end+done),/Malformed UI text delta/)
  await assert.rejects(read(Array.from({length:257},(_,i) => part('text-start',String(i))).join('')),
    /Too many concurrent UI text parts/)
})

test('UI adapter rejects HTTP errors and other stream formats and cancels the body', async () => {
  const cases = [
    [{status:403,headers},/HTTP 403/],
    [{headers:{'Content-Type':'text/event-stream'}},/Expected AI SDK/],
    [{headers:{...headers,'X-Vercel-AI-UI-Message-Stream':'v2'}},/Expected AI SDK/],
    [{headers:{...headers,'Content-Type':'application/ndjson'}},/Expected AI SDK/]
  ]
  for (const [options,pattern] of cases) {
    let cancelled = false
    const stream = new ReadableStream({cancel() { cancelled = true }})
    await assert.rejects(captureUIMessage(new Response(stream,options)),pattern)
    assert(cancelled)
  }
})
