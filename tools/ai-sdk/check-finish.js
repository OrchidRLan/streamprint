// Offline compatibility check with the pinned SDK. The serializer will
// forward malformed finish parts too, so validate the part independently.
import assert from 'node:assert/strict'
import {createUIMessageStreamResponse, uiMessageChunkSchema} from 'ai'
import {captureUIMessage} from '../../protocol.js'
import {createWriteRecorder} from '../../server-writes.js'
import {emitUIMessage,mockResult} from './mock.js'

// Use the write count as a clock. Check the marks against the actual
// serializer frames including a non-text block and a Unicode burst.
const chunks = []
const writer = createWriteRecorder(()=>chunks.length)
let headers, ended = false
await emitUIMessage({
  writeHead(status,fields){assert.equal(status,200); headers = fields},
  write(bytes){chunks.push(bytes); return true},
  end(){ended = true}
},[['A'],['雨','🚋x']],{writer})
assert(ended)
const textMarks = chunks.flatMap((chunk,i)=>
  Buffer.from(chunk).includes('"type":"text-delta"') ? [i+1] : [])
assert.equal(textMarks.length,3)
assert.deepEqual(writer.finish().events,textMarks.map((ms,i)=>[ms,[1,1,2][i]]))
const received = []
await captureUIMessage(new Response(Buffer.concat(chunks),{headers}),undefined,delta=>received.push(delta))
assert.deepEqual(received,['A','雨','🚋x'])
console.log('AI SDK server marks · three visible writes · reasoning and framing excluded')

// Start one layer earlier too. Both the normal and truncated mock responses
// reach [DONE]. Only the SDK's conversion of the model finish distinguishes them.
for (const reason of ['stop','length']) {
  const response = mockResult([['雨🌧']],reason).toUIMessageStreamResponse()
  const wire = await response.clone().text()
  assert.match(wire,/data: *\[DONE\]\s*$/)
  const finish = wire.split('\n').filter(line=>line.startsWith('data:') && !line.includes('[DONE]'))
    .map(line=>JSON.parse(line.slice(5))).find(part=>part.type === 'finish')
  assert.equal(finish?.finishReason,reason)
  const result = captureUIMessage(response)
  if (reason === 'length') await assert.rejects(result,{message:'UI message did not complete'})
  else assert.deepEqual((await result).events.map(([,n])=>n),[2])
}
console.log('Mock model → UI stream · stop and length both reached [DONE] · only stop recorded')

const schema = uiMessageChunkSchema()
const accepted = [undefined,'stop','tool-calls','other']
const incomplete = ['length','content-filter','error','interrupted']
const malformed = ['cutoff',null,{unified:'length'},['stop'],true,1,'']
for (const reason of [...accepted,...incomplete,...malformed]) {
  const finish = {type:'finish'}
  if (reason !== undefined) finish.finishReason = reason
  const {success} = await schema.validate(finish)
  assert.equal(success,!malformed.includes(reason),'The pinned UI finish schema changed')
  const stream = ReadableStream.from([
    {type:'text-start',id:'t'},
    {type:'text-delta',id:'t',delta:'雨🌧'},
    {type:'text-end',id:'t'},
    finish
  ])
  const result = captureUIMessage(createUIMessageStreamResponse({stream}))
  if (!success) await assert.rejects(result,{message:'Malformed UI finish reason'})
  else if (incomplete.includes(reason)) await assert.rejects(result,{message:'UI message did not complete'})
  else assert.deepEqual((await result).events.map(([,n])=>n),[2])
}
console.log('AI SDK finish reasons ·',accepted.length,'accepted ·',incomplete.length,'incomplete ·',malformed.length,'malformed')
