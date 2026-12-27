import {test} from 'node:test'
import assert from 'node:assert/strict'
import {capture} from '../protocol.js'

const part = (output_index,content_index) => ({output_index,content_index,item_id:'PRIVATE_ID'})
const delta = (i,j,delta) => ({type:'response.output_text.delta',...part(i,j),delta})
const done = (i,j,text) => ({type:'response.output_text.done',...part(i,j),text})
const message = (...items) => ({type:'message',role:'assistant',content:items.map(item=>
  typeof item === 'string' ? {type:'output_text',text:item} : item)})
const end = output => ({type:'response.completed',response:{status:'completed',output}})
const encode = events => new TextEncoder().encode(events.map(e=>
  'event: '+e.type+'\r\ndata: '+JSON.stringify(e)+'\r\n\r\n').join(''))
const run = (events,observe) => capture(new Response(encode(events)).body,'responses',undefined,observe)
const mismatch = {message:'Responses text length differs from streamed deltas'}

test('indexed snapshots validate interleaved parts without adding arrivals across UTF-8 splits',async()=>{
  const events = [
    delta(1,0,'a'),delta(2,0,'雨'),delta(1,2,'e\u0301'),delta(1,0,'🍵'),
    done(1,2,'e\u0301'),done(2,0,'雨'),done(1,0,'a🍵'),
    end([{type:'reasoning',summary:[{text:'PRIVATE_REASON'}]},
      message('a🍵',{type:'refusal',refusal:'PRIVATE_REFUSAL'},'e\u0301'),
      message('雨'),{type:'function_call',arguments:'PRIVATE_ARGS'}])
  ]
  const bytes = encode(events)
  const seen = []
  const body = new ReadableStream({start(controller) {
    for (let i=0;i<bytes.length;i++) controller.enqueue(bytes.subarray(i,i+1))
    controller.close()
  }})
  const trace = await capture(body,'responses',undefined,text=>seen.push(text))
  assert.deepEqual(seen,['a','雨','e\u0301','🍵'])
  assert.deepEqual(trace.events.map(e=>e[1]),[1,1,2,1])
  assert(!/PRIVATE|雨|🍵/.test(JSON.stringify(trace)))
})

test('a missing or extra delta fails at either the part snapshot or the final output',async()=>{
  const complete = end([message('a🍵')])
  for (const pieces of [[],['a'],['a','🍵','🍵']]) {
    for (const tail of [[done(0,0,'a🍵'),end()], [complete]]) {
      const seen = []
      const events = [...pieces.map(s=>delta(0,0,s)),...tail]
      await assert.rejects(run(events,s=>seen.push(s)),mismatch)
      assert.deepEqual(seen,pieces)
    }
  }
  await assert.rejects(run([delta(0,0,'a'),end([])]),mismatch)
  await assert.rejects(run([delta(0,0,'a'),end([{type:'function_call'}])]),mismatch)
  await assert.rejects(run([delta(0,0,'a'),delta(1,0,'b'),end([message('a')])]),mismatch)
})

test('equal totals cannot hide a changed length per indexed part or output item',async()=>{
  for (const events of [
    [delta(0,0,'a'),delta(0,1,'bc'),end([message('ab','c')])],
    [delta(0,0,'a'),delta(1,0,'bc'),end([message('ab'),message('c')])],
    [delta(0,0,'a'),delta(0,1,'bc'),done(0,0,'ab'),end()]
  ]) await assert.rejects(run(events),mismatch)
  // Equal-length substitutions cannot be distinguished by counts alone.
  const trace = await run([delta(0,0,'a'),done(0,0,'b'),end([message('c')])])
  assert.equal(trace.events[0][1],1)
})

test('compact Responses streams use typed final totals when the indices are missing',async()=>{
  const pieces = [{type:'response.output_text.delta',delta:'xy'},delta(1,0,'🍵')]
  const trace = await run([...pieces,done(1,0,'🍵'),end([message('xy'),message('🍵')])])
  assert.deepEqual(trace.events.map(e=>e[1]),[2,1])
  await assert.rejects(run([...pieces,end([message('xy')])]),mismatch)
  assert.equal((await run([...pieces,end()])).events.length,2)
  assert.equal((await run([delta(0,0,''),done(0,0,''),delta(0,1,'a'),end([message('','a')])])).events.length,1)
})

test('finished parts stay closed and invalid metadata or snapshots never reach diagnostics',async()=>{
  for (const tail of [
    [done(0,0,'x'),delta(0,0,'PRIVATE_TEXT')],
    [done(0,0,'x'),done(0,0,'x')],
    [done(-1,0,'PRIVATE_TEXT')],[delta(0,1.25,'PRIVATE_TEXT')],
    [delta(0,'PRIVATE_INDEX','x')],[done(0,null,'x')],
    [done(0,0,{text:'PRIVATE_TEXT'})],[done(0,0,'\ud800')],
    [end('PRIVATE_DATA')],[end([{type:'message',content:'PRIVATE_DATA'}])],
    [end([message({type:'output_text',text:['PRIVATE_TEXT']})])]
  ]) {
    await assert.rejects(run([delta(0,0,'x'),...tail,end()]),err=>
      /Responses|Unicode/.test(err.message) && !err.message.includes('PRIVATE'))
  }
})

test('empty part snapshots cannot build unbounded state outside the visible chunk limit',async()=>{
  const events = Array.from({length:50000},(_,i)=>done(i,0,''))
  await assert.rejects(run([...events,delta(50000,0,'x'),end()]),/Too many Responses text parts/)
})
