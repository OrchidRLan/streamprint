// Optional interop lab. Load the SDK only for --ai-sdk and keep its dependency
// tree separate from the offline viewer, probe, and ordinary browser tests.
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

export function emitUIMessage(res,groups) {
  mockResult(groups).pipeUIMessageStreamToResponse(res,{sendReasoning:true})
}
