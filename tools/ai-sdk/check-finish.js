// Offline compatibility check with the pinned SDK. The serializer will
// forward malformed finish parts too, so validate the part independently.
import assert from 'node:assert/strict'
import {createUIMessageStreamResponse, uiMessageChunkSchema} from 'ai'
import {captureUIMessage} from '../../protocol.js'
import {mockResult} from './mock.js'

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
