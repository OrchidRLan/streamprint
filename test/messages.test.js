import {test} from 'node:test'
import assert from 'node:assert/strict'
import {capture,probe} from '../probe.js'

const event = (type,fields={})=>'event: '+type+'\r\ndata: '+JSON.stringify({type,...fields})+'\r\n\r\n'
const start = event('message_start',{message:{role:'assistant',content:[],id:'private'}})
const open = (index,type='text')=>event('content_block_start',{index,content_block:{type,text:''}})
const delta = (index,text,type='text_delta')=>event('content_block_delta',{index,delta:{type,text}})
const close = index=>event('content_block_stop',{index})
const reason = stop_reason=>event('message_delta',{delta:{stop_reason}})
const end = event('message_stop')
const text = open(0)+delta(0,'绿🚋')+close(0)
const valid = start+text+reason('end_turn')+end
const read = (data,observer)=>capture(new Response(data).body,'messages',undefined,observer)

test('Messages handles every UTF-8 split, named SSE events and data-only relays',async()=>{
  const bytes = new TextEncoder().encode(valid)
  for (let i=1; i<bytes.length; i++) {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.subarray(0,i))
        controller.enqueue(bytes.subarray(i))
        controller.close()
      }
    })
    const trace = await capture(body,'messages')
    assert.deepEqual(trace.events.map(([,n])=>n),[2])
  }
  assert.equal((await read(valid.replace(/^event: .*\r\n/gm,''))).events[0][1],2)
})

test('Messages counts visible blocks only and handles multiple top-level updates',async()=>{
  const mixed = [
    event('ping'),start,open(0,'thinking'),delta(0,'private','thinking_delta'),
    delta(0,'private','signature_delta'),close(0),open(1),delta(1,'A'),
    delta(1,'private','citations_delta'),delta(1,''),event('future',{text:'private'}),close(1),
    open(2,'tool_use'),delta(2,'private','input_json_delta'),close(2),
    open(3,'web_search_tool_result'),close(3),open(4),delta(4,'水☁️'),close(4),
    event('message_delta',{delta:{},usage:{output_tokens:987}}),reason('tool_use'),event('ping'),end
  ].join('')
  const seen = []
  const trace = await read(mixed,s=>seen.push(s))
  assert.deepEqual(seen,['A','水☁️'])
  assert.deepEqual(trace.events.map(([,n])=>n),[1,3])
  assert.equal(trace.events[0][0],trace.events[1][0])
  assert(!JSON.stringify(trace).includes('private'))
  const stop = await read(start+text+reason('stop_sequence')+end)
  assert.equal(stop.events.length,1)
  await assert.rejects(read(start+open(0,'tool_use')+close(0)+reason('tool_use')+end),/No visible text/)
})

test('Messages rejects out-of-order blocks, unusable deltas and duplicate starts',async()=>{
  const bad = [
    text,start+start+text,start+text+open(0),start+open(0)+delta(1,'private')+close(0),
    start+open(0)+open(1)+close(1),start+delta(0,'private'),start+open(0)+close(1),
    start+open(0,'thinking')+delta(0,'private')+close(0),start+open(0)+delta(0,{text:'private'})+close(0),
    start+open(0)+delta(0,'private'),start+text+reason('end_turn')+open(1)+close(1),
    start+text+event('content_block_start',{index:1,content_block:{type:'text',text:'private'}}),
    start+text+event('message_delta',{delta:'private'}),
    valid.replace('event: content_block_delta','event: ping'),
    start+text+reason('stop_sequence')+reason('tool_use')
  ]
  for (const body of bad) {
    await assert.rejects(read(body+reason('end_turn')+end),e=>!e.message.includes('private'))
  }
})

test('Messages invalidates partial output and redacts provider failures even after valid deltas',async()=>{
  for (const tail of [
    '',end,reason(null)+end,reason('end_turn'),reason('end_turn')+'data: [DONE]\n\n',
    reason('end_turn')+end.trimEnd()+'\n',event('error',{error:{message:'private'}}),
    ...['max_tokens','refusal','pause_turn','model_context_window_exceeded','private'].map(s=>reason(s)+end)
  ]) {
    const seen = []
    await assert.rejects(read(start+text+tail,s=>seen.push(s)),e=>!e.message.includes('private'))
    assert.deepEqual(seen,['绿🚋'])
  }
})

test('Messages cancels an open connection after the final event or a bad block',async()=>{
  for (const stream of [valid,start+delta(0,'private')]) {
    let cancelled = false
    const body = new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode(stream)) },
      cancel() { cancelled = true }
    })
    if (stream===valid) await capture(body,'messages')
    else await assert.rejects(capture(body,'messages'),/block delta/)
    await new Promise(resolve=>setImmediate(resolve))
    assert(cancelled)
  }
})

test('the Messages probe isolates provider keys, requires SSE and never sends keys to loopback',async t=>{
  for (const [name,value] of Object.entries({STREAMPRINT_ORIGIN:'https://example.invalid',STREAMPRINT_MESSAGES_ORIGIN:'https://example.invalid',STREAMPRINT_KEY:'bearer-only',STREAMPRINT_MESSAGES_KEY:'messages-only'})) {
    const previous = process.env[name]
    process.env[name] = value
    t.after(()=>{
      if (previous===undefined) delete process.env[name]
      else process.env[name] = previous
    })
  }
  const calls = []
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls.push(options)
    const sse = !url.searchParams.has('ndjson')
    return new Response(sse ? valid : '{"response":"private","done":true}',{
      headers:{'content-type':sse?'text/event-stream':'application/ndjson'}
    })
  })
  const request = url=>probe(url,'fixture','test')
  await assert.rejects(request('https://other.invalid/v1/messages'),/STREAMPRINT_MESSAGES_ORIGIN/)
  assert.equal(calls.length,0)
  await request('https://example.invalid/proxy/v1/messages/?tag=test')
  await request('http://localhost/v1/messages')
  await request('http://127.0.0.1/v1/messages')
  await request('http://[::1]/v1/messages')
  await assert.rejects(request('https://example.invalid/v1/messages?ndjson'),/Expected SSE for Messages/)
  delete process.env.STREAMPRINT_MESSAGES_KEY
  await request('https://example.invalid/v1/messages')
  for (const [i,{headers,body,redirect}] of calls.entries()) {
    assert.equal(headers['anthropic-version'],'2026-10-21')
    assert.equal(headers.Authorization,undefined)
    assert.equal(headers['x-api-key'],i===0||i===4 ? 'messages-only' : undefined)
    assert.equal(redirect,'error')
    assert.deepEqual(JSON.parse(body),{
      messages:[{role:'user',content:'test'}],model:'fixture',max_tokens:1024,stream:true
    })
  }
  process.env.STREAMPRINT_MESSAGES_KEY = 'messages-only'
  await request('https://example.invalid/v1/messages-extra?ndjson')
  assert.equal(calls.at(-1).headers.Authorization,'Bearer bearer-only')
  assert.equal(calls.at(-1).headers['x-api-key'],undefined)
  assert.equal(calls.at(-1).headers['anthropic-version'],undefined)
})
