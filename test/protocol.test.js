import {test} from 'node:test'
import assert from 'node:assert/strict'
import {capture, probe} from '../probe.js'

function stream(...parts) {
  return new ReadableStream({
    start(controller) {
      for (const part of parts) {
        controller.enqueue(typeof part === 'string' ? new TextEncoder().encode(part) : part)
      }
      controller.close()
    }
  })
}

const sse = 'data: {"choices":[{"delta":{"content":"雨🌈"}}]}'
const ndjson = '{"response":"rain"}'
const sizes = trace => trace.events.map(pair => pair[1])

test('all SSE line endings work at every byte split, including BOM and mixed delimiters', async () => {
  for (const newline of ['\r', '\r\n', '\n']) {
    const bytes = new TextEncoder().encode(
      '\uFEFF: ready\n' + sse + newline.repeat(2) + 'data:[DONE]' + newline.repeat(2))
    for (let i = 1; i < bytes.length; i++) {
      const result = await capture(stream(bytes.slice(0,i), bytes.slice(i)), 'sse')
      assert.deepEqual(sizes(result), [2])
    }
  }
})

test('only choice zero contributes even when choices arrive in a different order', async () => {
  const other = {index:1,delta:{content:'ignore me'}}
  const first = {index:0,delta:{content:'abc'}}
  const events = [[other], [other,first], []].map(choices =>
    'data: ' + JSON.stringify({choices}) + '\n\n').join('')
  assert.deepEqual(sizes(await capture(stream(events+'data: [DONE]\n\n'), 'sse')), [3])
})

test('SSE requires a complete blank-line delimiter even for [DONE]', async () => {
  await assert.rejects(capture(stream(sse+'\n\ndata: [DONE]\n'), 'sse'), /completion marker/)
})

test('NDJSON cannot be completed by an SSE sentinel', async () => {
  await assert.rejects(capture(stream(ndjson+'\n[DONE]\n'), 'ndjson'), /Malformed/)
})

test('malformed events and explicit error events never echo upstream text', async () => {
  for (const raw of ['secret','null','[]','"secret"']) {
    await assert.rejects(capture(stream(raw+'\n'), 'ndjson'), {message:'Malformed stream data'})
  }
  await assert.rejects(capture(stream(sse+'\n\nevent: error\ndata: secret\n\n'), 'sse'),
    {message:'Upstream reported an error'})
  await assert.rejects(capture(stream(Uint8Array.of(0xff)), 'sse'), /UTF-8|utf-8/)
})

test('limits apply to complete and fragmented records and accumulated SSE fields', async () => {
  const half = 'x'.repeat(2**20)
  const row = '{"response":"' + half + half + '","done":true}\n'
  await assert.rejects(capture(stream(row), 'ndjson'), /Oversize/)
  await assert.rejects(capture(stream(row.slice(0,-5),row.slice(-5)), 'ndjson'), /Oversize/)
  await assert.rejects(capture(stream('data: '+half+'\ndata: '+half+'\n\n'), 'sse'), /Oversize/)
  await assert.rejects(capture(stream('data:\n'.repeat(4097)+'\n'), 'sse'), /Oversize/)
})

test('a batch of arrivals shares the delivery timestamp and never exceeds viewer capacity', async () => {
  const batch = (ndjson+'\n').repeat(50000)
  const trace = await capture(stream(batch+'{"done":true}'), 'ndjson')
  assert.equal(trace.events.length,50000)
  assert.equal(trace.events[0][0],trace.events.at(-1)[0])
  await assert.rejects(capture(stream(batch+ndjson+'\n{"done":true}'), 'ndjson'), /50,000/)
})

test('a missing body or unknown format fails clearly', async () => {
  await assert.rejects(capture(null,'sse'), /Missing stream body/)
  await assert.rejects(capture(stream(ndjson),'other'), /Unsupported stream format/)
})

test('the HTTP probe matches exact media types regardless of casing or parameters', async t => {
  const replies = [
    new Response(sse+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'Text/Event-Stream; charset=utf-8'}}),
    new Response('{"response":"☀","done":true}',{headers:{'content-type':'Application/X-NDJSON'}}),
    new Response(ndjson+'\n{"done":true}',{headers:{'content-type':'text/plain; note=ndjson'}}),
    new Response(null,{status:204,headers:{'content-type':'text/event-stream'}})
  ]
  t.mock.method(globalThis,'fetch',async () => replies.shift())
  const run = () => probe('http://127.0.0.1:11434/api/chat','fixture','hello')
  assert.deepEqual(sizes(await run()),[2])
  assert.deepEqual(sizes(await run()),[1])
  await assert.rejects(run(), /Expected SSE or NDJSON/)
  await assert.rejects(run(), /Missing stream body/)
})

test('Ollama generate uses a prompt while chat uses messages, without forwarding remote credentials to localhost', async t => {
  const calls = []
  const key = process.env.STREAMPRINT_KEY
  process.env.STREAMPRINT_KEY = 'fixture-only'
  t.after(() => {
    if (key === undefined) delete process.env.STREAMPRINT_KEY
    else process.env.STREAMPRINT_KEY = key
  })
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(options)
    return new Response('{"response":"ok","done":true}', {headers:{'content-type':'application/x-ndjson'}})
  })
  await probe('http://localhost:11434/api/generate/?x=1', 'fixture', 'hello')
  await probe('http://[::1]:11434/api/chat', 'fixture', 'hello')
  await probe('https://example.invalid/v1/chat/completions', 'fixture', 'hello')
  assert.deepEqual(JSON.parse(calls[0].body), {model:'fixture',stream:true,prompt:'hello'})
  for (const call of calls.slice(1)) {
    assert.deepEqual(JSON.parse(call.body), {model:'fixture',stream:true,messages:[{role:'user',content:'hello'}]})
  }
  assert.deepEqual(calls.map(call => call.headers.Authorization), [undefined, undefined, 'Bearer fixture-only'])
  assert(calls.every(call => call.redirect === 'error'))
  await assert.rejects(probe('http://example.invalid/', 'fixture', 'hello'), /HTTPS/)
  await assert.rejects(probe('https://user:secret@example.invalid/', 'fixture', 'hello'), /Credentials/)
  assert.equal(calls.length,3)
})

test('unsupported HTTP responses are cancelled and their bodies stay private', async t => {
  let cancelled = 0
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('private')) },
    cancel() { cancelled++ }
  }), {status:429}))
  await assert.rejects(probe('http://localhost/api/chat', 'fixture', 'hello'), {message:'HTTP 429'})
  assert.equal(cancelled,1)
})

test('the optional observer sees only visible deltas and traces still omit content', async () => {
  const seen = []
  const body = stream('data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n'+
    sse+'\n\n'+sse+'\n\ndata: [DONE]\n\n')
  const result = await capture(body, 'sse', undefined, text => seen.push(text))
  assert.deepEqual(seen,['雨🌈','雨🌈'])
  assert.deepEqual(sizes(result),[2,2])
  assert(!JSON.stringify(result).includes('雨'))
  const nd = await capture(stream('{"message":{"thinking":"hidden","content":"a"}}\n{"done":true}'),
    'ndjson', undefined, text => seen.push(text))
  assert.deepEqual(seen,['雨🌈','雨🌈','a'])
  assert.deepEqual(sizes(nd),[1])
})

test('an observer failure aborts capture instead of returning a partial trace', async () => {
  const body = stream(sse+'\n\ndata: [DONE]\n\n')
  await assert.rejects(capture(body, 'sse', undefined, () => { throw Error('Render failed') }),
    {message:'Render failed'})
})
