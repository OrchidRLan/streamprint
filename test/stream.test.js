import test from 'node:test'
import assert from 'node:assert/strict'
import {capture} from '../probe.js'
import '../metrics.js'

function split(text){
  return new ReadableStream({start(controller){
    for(const byte of new TextEncoder().encode(text)) controller.enqueue(Uint8Array.of(byte))
    controller.close()
  }})
}
test('SSE across UTF-8 and CRLF boundaries ignores comments and roles',async()=>{
  const result=await capture(split(': ping\r\n\r\ndata: {"choices":[{"delta":{"role":"assistant"}}]}\r\n\r\ndata: {"choices":\r\ndata: [{"delta":{"content":"雪🌨"}}]}\r\n\r\ndata: [DONE]\r\n\r\n'),'sse')
  assert.deepEqual(result.events.map(e=>e[1]),[2])
  assert(!JSON.stringify(result).includes('雪'))
})
test('Ollama chat and generate records without a trailing newline',async()=>{
  const result=await capture(split('{"message":{"thinking":"private","content":"雨"}}\n{"response":"cloud","done":true}'),'ndjson')
  assert.deepEqual(result.events.map(e=>e[1]),[1,5])
})
test('partial output cannot silently pass',async()=>{
  await assert.rejects(capture(split('{"response":"partial"}\n'),'ndjson'),/completion marker/)
})
test('an empty stream has no latency measurement',async()=>{
  await assert.rejects(capture(split('data: [DONE]\n\n'),'sse'),/No visible/)
})
test('upstream errors omit private payload',async()=>{
  await assert.rejects(capture(split('{"error":"secret"}\n'),'ndjson'),{message:'Upstream reported an error'})
})
test('initial wait excluded and simultaneous arrivals preserved',()=>{
  const t=summarize({version:1,events:[[500,4],[500,2],[650,1]]})
  assert.deepEqual([t.first,t.gap,t.total,t.from,t.end],[500,150,7,500,650])
  assert.equal(summarize({version:1,events:[[100,1]]}).gap,null)
})
test('reject malformed or unordered imports',()=>{
  for(const events of [[],[[1,0]],[[10,1],[0,1]],[[1,'2']],[[NaN,3]],[[0,3,4]]])
    assert.throws(()=>summarize({version:1,events}))
})
