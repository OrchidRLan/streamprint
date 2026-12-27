// No Node imports. This reader also accepts a browser Fetch response body.
const MAX_LINE = 2 ** 21
const MAX_FIELDS = 4096
const MAX_CHUNKS = 50000

function parseRecord(raw) {
  let obj
  try {
    obj = JSON.parse(raw)
  } catch {
    // JSON.parse can include the source text in the exception message.
    throw Error('Malformed stream data')
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error('Malformed stream data')
  if (obj.error) throw Error('Upstream reported an error')
  return obj
}

function choiceZero(choices) {
  if (choices == null) return
  if (!Array.isArray(choices)) throw Error('Malformed stream data')
  const zero = choices.find(item => item?.index === 0)
  if (zero) return zero
  // Some compatible servers omit index on the single-choice path.
  if (choices.length === 1 && choices[0]?.index === undefined) return choices[0]
}

// Responses uses the same SSE framing as Chat Completions but has different
// delta fields and a response-level terminal event. Part snapshots repeat
// text, so counting them would both inflate the total and invent late arrivals.
function responseEvent(obj, eventType) {
  const {type, response} = obj
  if (typeof type !== 'string' || !type || (eventType && eventType !== 'message' && eventType !== type)) {
    throw Error('Malformed Responses event')
  }
  switch (type) {
    case 'response.output_text.delta':
      if (typeof obj.delta !== 'string') throw Error('Malformed Responses delta')
      return {text:obj.delta}
    case 'response.completed':
      if (response?.status !== 'completed' || response.error || response.incomplete_details) {
        throw Error('Invalid Responses completion')
      }
      return {done:true}
    case 'response.failed':
    case 'response.incomplete':
    case 'response.cancelled':
    case 'error':
      throw Error('Upstream did not complete the response')
    default:
      return {}
  }
}

export function formatOf(contentType) {
  const mime = (contentType || '').split(';', 1)[0].trim().toLowerCase()
  if (mime === 'text/event-stream') return 'sse'
  if (mime === 'application/x-ndjson' || mime === 'application/ndjson') return 'ndjson'
  throw Error('Expected SSE or NDJSON')
}

// Timestamp the decoded block that completes a record. Do not charge JSON
// parsing time to additional events already present in the same block.
// An optional synchronous observer receives visible deltas as they are parsed.
// The returned trace still contains only timings and lengths.
export async function capture(body, format, start = performance.now(), onText) {
  if (!body) throw Error('Missing stream body')
  const responses = format === 'responses'
  const sse = format === 'sse' || responses
  if (!sse && format !== 'ndjson') throw Error('Unsupported stream format')
  const events = []
  let observed = 0
  let done = false
  let eventType = ''

  function record(raw) {
    if (format === 'sse' && raw.trim() === '[DONE]') {
      done = true
      return
    }
    const obj = parseRecord(raw)
    let text
    if (responses) {
      const event = responseEvent(obj, eventType)
      text = event.text
      done = event.done === true
    } else if (sse) {
      text = choiceZero(obj.choices)?.delta?.content
    } else {
      text = obj.message?.content ?? obj.response
      done = obj.done === true
    }
    if (typeof text === 'string' && text.length) {
      if (events.length >= MAX_CHUNKS) throw Error('Trace exceeds 50,000 visible chunks')
      let size = 0
      for (const _ of text) size++
      events.push([observed, size])
      onText?.(text)
    }
  }

  let data = []
  let size = 0
  function line(value) {
    if (value.length > MAX_LINE) throw Error('Oversize event')
    if (!sse) {
      if (value.trim()) record(value)
      return
    }
    if (value === '') {
      if (eventType === 'error') throw Error('Upstream reported an error')
      if (data.length) record(data.join('\n'))
      data = []
      size = 0
      eventType = ''
      return
    }
    if (value.startsWith(':')) return
    const colon = value.indexOf(':')
    const field = colon < 0 ? value : value.slice(0, colon)
    const content = colon < 0 ? '' : value.slice(colon + 1).replace(/^ /, '')
    if (field === 'event') eventType = content
    if (field === 'data') {
      size += content.length + (data.length ? 1 : 0)
      if (size > MAX_LINE || data.length >= MAX_FIELDS) throw Error('Oversize event')
      data.push(content)
    }
  }

  // Accept CR, LF and CRLF for SSE. A CR at a block boundary completes a
  // line immediately, but an LF following it must not dispatch a second line.
  let pending = ''
  let skipLF = false
  const eol = sse ? /\r\n?|\n/g : /\n/g
  const decoder = new TextDecoderStream('utf-8', {fatal:true})
  for await (const block of body.pipeThrough(decoder)) {
    observed = Math.round(performance.now() - start)
    let from = skipLF && block[0] === '\n' ? 1 : 0
    skipLF = sse && block.endsWith('\r')
    eol.lastIndex = from
    let match
    while ((match = eol.exec(block))) {
      line(pending + block.slice(from, match.index))
      pending = ''
      from = eol.lastIndex
      if (done) break
    }
    if (done) break
    pending += block.slice(from)
    if (pending.length > MAX_LINE) throw Error('Oversize event')
  }
  if (!done && !sse && pending.trim()) line(pending)
  if (!done) throw Error('Stream ended before its completion marker')
  if (!events.length) throw Error('No visible text received')
  return {version:1, events}
}
