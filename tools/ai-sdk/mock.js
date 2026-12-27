// Optional interop lab. Load the SDK only for --ai-sdk and keep its dependency
// tree separate from the offline viewer, probe, and ordinary browser tests.
import {once} from 'node:events'
import {streamText} from 'ai'
import {MockLanguageModelV3} from 'ai/test'

async function* parts(groups,unified) {
  yield {type:'stream-start',warnings:[]}
  yield {type:'reasoning-start',id:'r'}
  yield {type:'reasoning-delta',id:'r',delta:'This synthetic reasoning must stay out of the DOM.'}
  yield {type:'reasoning-end',id:'r'}
  yield {type:'text-start',id:'t'}
  for await (const group of groups) {
    for (const delta of group) yield {type:'text-delta',id:'t',delta}
  }
  yield {type:'text-end',id:'t'}
  yield {type:'finish',finishReason:{unified,raw:unified},
    usage:{inputTokens:{total:undefined},outputTokens:{total:undefined}}}
}

// The model is a local test double. The AI SDK handles conversion from
// model events to UI message parts, including actual HTTP headers and SSE.
export function mockResult(groups,unified = 'stop') {
  const model = new MockLanguageModelV3({
    doStream:async () => ({stream:ReadableStream.from(parts(groups,unified))})
  })
  return streamText({model,prompt:'Local timing fixture',maxRetries:0})
}

export async function emitUIMessage(res,groups,{writer}={}) {
  const result = mockResult(groups)
  if (!writer) return result.pipeUIMessageStreamToResponse(res,{sendReasoning:true})

  // The pinned serializer yields one complete frame per chunk *before*
  // HTTP. Check that fixture contract here. Fetch can split anywhere.
  const response = result.toUIMessageStreamResponse({sendReasoning:true})
  res.writeHead(response.status,Object.fromEntries(response.headers))
  const decoder = new TextDecoder('utf-8',{fatal:true})
  for await (const frame of response.body) {
    if (res.destroyed) return
    const match = /^data: ([^\r\n]+)\n\n$/.exec(decoder.decode(frame))
    if (!match) throw Error('Expected one complete SDK frame per serializer chunk.')
    const part = match[1] === '[DONE]' ? null : JSON.parse(match[1])
    const ready = res.write(frame)
    if (part?.type === 'text-delta') writer.mark(part.delta)
    if (!ready) await once(res,'drain',{signal:AbortSignal.timeout(15000)})
  }
  res.end()
}
