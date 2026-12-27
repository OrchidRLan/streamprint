import test from 'node:test'
import assert from 'node:assert/strict'
import {capture} from '../protocol.js'

const sse = row => 'data: '+JSON.stringify(row)+'\r\n\r\n'
const choice = row => sse({choices:[{index:0,...row}]})
const end = 'data: [DONE]\r\n\r\n'
const usage = sse({choices:[],usage:{completion_tokens:7}})
const first = choice({delta:{content:'雨🌧'},finish_reason:null})
const text = (payload,format,seen=[]) =>
  capture(new Response(payload).body,format,undefined,delta=>seen.push(delta))

async function everySplit(payload,format,check) {
  const bytes = new TextEncoder().encode(payload)
  for (let split=1;split<bytes.length;split++) {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0,split))
        controller.enqueue(bytes.slice(split))
        controller.close()
      }
    })
    await check(capture(stream,format))
  }
}

test('choice zero accepts a final delta and usage after stop across every UTF-8 split',async()=>{
  const events = first+sse({choices:[
    {index:1,finish_reason:'length',delta:{content:'ignored'}},
    {index:0,finish_reason:'stop',delta:{content:'!'}}
  ]})+usage+end
  await everySplit(events,'sse',async pending=>{
    const result = await pending
    assert.deepEqual(result.events.map(e=>e[1]),[2,1])
  })
})

test('a length cutoff fails even when the SSE sentinel or NDJSON end is intact',async()=>{
  await everySplit(first+choice({finish_reason:'length',delta:{}})+usage+end,'sse',
    pending=>assert.rejects(pending,/token limit/))
  const nd = '{"message":{"content":"雨🌧"},"done":false}\n{"done":true,"done_reason":"length"}'
  await everySplit(nd,'ndjson',pending=>assert.rejects(pending,/token limit/))
})

test('reject filtered, unknown and inconsistent Chat endings without leaking private payloads',async()=>{
  for (const reason of ['content_filter','length','private-reason',{},false,0,'']) {
    const seen = []
    const terminal = choice({finish_reason:reason,delta:{content:'private-output'}})
    await assert.rejects(text(first+terminal+usage+end,'sse',seen),
      err=>!err.message.includes('private') && /filter|limit|finish reason/.test(err.message))
    assert.deepEqual(seen,['雨🌧'])
  }
  const stop = choice({finish_reason:'stop',delta:{}})
  for (const tail of [choice({delta:{content:'private'}}),choice({finish_reason:'tool_calls'})])
    await assert.rejects(text(first+stop+tail+end,'sse'),/after.*finish/)
  await assert.rejects(text(first+stop+usage,'sse'),/completion marker/)
})

test('missing finish reasons fail on declared chat chunks, compact compatible streams still work',async()=>{
  const declared = sse({object:'chat.completion.chunk',choices:[{index:0,delta:{content:'ok'}}]})
  const compact = sse({choices:[{delta:{content:'ok'}}]})
  for (const prefix of [first,declared]) {
    const unrelated = sse({choices:[{index:1,finish_reason:'stop'}]})
    await assert.rejects(text(prefix+unrelated+usage+end,'sse'),/Missing.*finish reason/)
  }
  assert.equal((await text(compact+end,'sse')).events.length,1)
  for (const reason of ['stop','tool_calls','function_call']) {
    const tail = sse({choices:[{finish_reason:reason,delta:{content:null,tool_calls:[{}]}}]})
    const result = await text(first+tail+usage+end,'sse')
    assert.deepEqual(result.events.map(e=>e[1]),[2])
  }
})

test('Ollama keeps final text on a normal stop, rejects unsupported or premature stop reasons',async()=>{
  for (const delta of [{response:'雨🌧'},{message:{content:'雨🌧'}}]) {
    const terminal = JSON.stringify({...delta,done:true,done_reason:'stop'})
    await everySplit(terminal,'ndjson',async pending=>{
      assert.equal((await pending).events[0][1],2)
    })
    for (const fields of [{done:true,done_reason:'private-reason'}, {done:true,done_reason:0},
      {done:true,done_reason:'length'}, {done:false,done_reason:'stop'}, {done:'true'}]) {
      const seen = []
      const input = '{"response":"first"}\n'+JSON.stringify({...delta,...fields})+'\n{"done":true}\n'
      await assert.rejects(text(input,'ndjson',seen),err=>!err.message.includes('private'))
      assert.deepEqual(seen,['first'])
    }
  }
})

test('malformed deltas cannot disappear into an otherwise complete timing trace',async()=>{
  for (const content of [123,false,['private'],{text:'private'}]) {
    await assert.rejects(text(first+choice({delta:{content},finish_reason:'stop'})+end,'sse'),/Malformed/)
    for (const part of [{response:content},{message:{content}}]) {
      const input = '{"response":"x"}\n'+JSON.stringify({...part,done:true})
      await assert.rejects(text(input,'ndjson'),/Malformed/)
    }
  }
  const ambiguous = sse({choices:[{index:0,finish_reason:'stop'},{index:0,finish_reason:'length'}]})
  await assert.rejects(text(first+ambiguous+end,'sse'),/Duplicate/)
})

test('cancel an open stream at a known cutoff without waiting for another block',{timeout:5000},async()=>{
  for (const [format,payload] of [
    ['sse',first+choice({finish_reason:'length'})],
    ['ndjson','{"response":"a"}\n{"done":true,"done_reason":"length"}\n']
  ]) {
    let onCancel
    const cancelled = new Promise(resolve=>{onCancel=resolve})
    const body = new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode(payload)) },
      cancel() { onCancel() }
    })
    await assert.rejects(capture(body,format),/token limit/)
    await cancelled
  }
})

test('invalid choice and message shapes cannot mask a truncated stream',async()=>{
  const stop = choice({finish_reason:'stop'})
  for (const choices of [[null],['private'],[{index:'0'}],[{index:-1}],
    [{delta:{}},{index:1}],[{index:0,delta:['private']}]]){
    await assert.rejects(text(first+sse({choices})+stop+end,'sse'),
      err=>err.message.startsWith('Malformed') && !err.message.includes('private'))
  }
  await assert.rejects(text('{"response":"a"}\n{"message":"private","done":true}','ndjson'),
    {message:'Malformed Ollama message'})
})
