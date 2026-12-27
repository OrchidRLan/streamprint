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
  let zero
  for (const choice of choices) {
    if (!choice || typeof choice !== 'object' || Array.isArray(choice))
      throw Error('Malformed Chat Completions choice')
    // Compact compatible servers may omit the index on a single choice.
    if (choices.length === 1 && choice.index === undefined) return choice
    if (!Number.isSafeInteger(choice.index) || choice.index < 0)
      throw Error('Malformed Chat Completions index')
    if (choice.index !== 0) continue
    if (zero) throw Error('Duplicate Chat Completions choice zero')
    zero = choice
  }
  return zero
}

// The choice ends before the SSE stream. Usage and other choices may still
// arrive before [DONE]. An explicit cutoff invalidates all provisional text.
function chatReader() {
  let expectsReason = false, finish
  return {
    text(obj) {
      if (obj.object === 'chat.completion.chunk') expectsReason = true
      const choice = choiceZero(obj.choices)
      if (!choice) return
      if (Object.hasOwn(choice,'finish_reason')) expectsReason = true
      const {delta,finish_reason:reason} = choice
      if (reason === 'length') throw Error('Chat Completions output reached the token limit')
      if (reason === 'content_filter') throw Error('Chat Completions output was filtered')
      if (reason != null && !['stop','tool_calls','function_call'].includes(reason))
        throw Error('Unsupported Chat Completions finish reason')
      if (delta != null && (typeof delta !== 'object' || Array.isArray(delta)))
        throw Error('Malformed Chat Completions delta')
      const text = delta?.content
      if (text != null && typeof text !== 'string') throw Error('Malformed Chat Completions text')
      if (finish && (text || (reason && reason !== finish)))
        throw Error('Unexpected Chat Completions data after choice finish')
      if (reason) finish = reason
      return text
    },
    end() {
      // Some compact SSE fixtures supply just choices[].delta and [DONE].
      if (expectsReason && !finish) throw Error('Missing Chat Completions finish reason')
    }
  }
}

function ollamaText(obj) {
  const {message,done,done_reason:reason} = obj
  if (reason === 'length') throw Error('Ollama output reached the token limit')
  if (reason != null && (reason !== 'stop' || done !== true))
    throw Error('Unexpected Ollama completion reason')
  if (done !== undefined && typeof done !== 'boolean') throw Error('Malformed Ollama completion')
  if (message != null && (typeof message !== 'object' || Array.isArray(message)))
    throw Error('Malformed Ollama message')
  const text = message?.content ?? obj.response
  if (text != null && typeof text !== 'string') throw Error('Malformed Ollama text')
  return text
}

function countPoints(text,kind='delta') {
  let size = 0
  for (const point of text) {
    // JSON escapes can produce lone surrogates even after strict UTF-8 decoding.
    const code = point.codePointAt(0)
    if (code >= 0xd800 && code <= 0xdfff) throw Error('Invalid Unicode text '+kind)
    size++
  }
  return size
}

// A Responses snapshot is evidence about earlier arrivals. Never emit it
// as another delta. Retain only positions, lengths and completion flags.
function responsesReader() {
  const parts = new Map()
  let total = 0, indexed = true
  function locate({output_index:i,content_index:j}) {
    for (const n of [i,j]) {
      if (n !== undefined && (!Number.isSafeInteger(n) || n < 0))
        throw Error('Invalid Responses text index')
    }
    if (i === undefined || j === undefined) return
    const key = i+':'+j
    if (!parts.has(key)) {
      if (parts.size >= MAX_CHUNKS) throw Error('Too many Responses text parts')
      parts.set(key,{size:0,closed:false})
    }
    const part = parts.get(key)
    if (part.closed) throw Error('Unexpected Responses data after text part finish')
    return part
  }
  function check(expected,observed) {
    if (expected !== observed) throw Error('Responses text length differs from streamed deltas')
  }
  function snapshot(text) {
    if (typeof text !== 'string') throw Error('Malformed Responses text snapshot')
    return countPoints(text,'snapshot')
  }
  function verifyOutput(output) {
    if (output === undefined) return
    if (!Array.isArray(output)) throw Error('Invalid Responses output')
    let size = 0, complete = true
    for (const [i,item] of output.entries()) {
      // A compact proxy can omit types. It gives no reliable total.
      if (!item?.type) complete = false
      if (item?.type !== 'message' || (item.role && item.role !== 'assistant')) continue
      if (!Array.isArray(item.content)) throw Error('Invalid Responses message')
      for (const [j,part] of item.content.entries()) {
        if (!part?.type) complete = false
        if (part?.type !== 'output_text') continue
        const length = snapshot(part.text)
        if (indexed) check(length,parts.get(i+':'+j)?.size ?? 0)
        size += length
      }
    }
    if (complete) check(size,total)
  }
  return (obj,eventType) => {
    const {type,response} = obj
    if (typeof type !== 'string' || !type || (eventType && eventType !== 'message' && eventType !== type))
      throw Error('Malformed Responses event')
    switch (type) {
      case 'response.output_text.delta': {
        if (typeof obj.delta !== 'string') throw Error('Malformed Responses delta')
        const part = locate(obj)
        const size = countPoints(obj.delta)
        total += size
        if (part) part.size += size
        else if (size) indexed = false
        return {text:obj.delta,size}
      }
      case 'response.output_text.done': {
        const part = locate(obj)
        const length = snapshot(obj.text)
        if (indexed && part) check(length,part.size)
        if (part) part.closed = true
        return {}
      }
      case 'response.completed':
        if (response?.status !== 'completed' || response.error || response.incomplete_details)
          throw Error('Invalid Responses completion')
        verifyOutput(response.output)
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
}

// One append-only Anthropic Messages response. Track the current block
// without retaining message IDs, block payloads, tool inputs or signatures.
function messagesReader() {
  let started = false, next = 0, block = null, finishing = false, reason
  return (obj,eventType) => {
    const {type,index,delta} = obj
    if (typeof type !== 'string' || !type || (eventType && eventType !== 'message' && eventType !== type))
      throw Error('Malformed Messages event')
    switch (type) {
      case 'error':
        throw Error('Upstream reported an error')
      case 'message_start':
        if (started || obj.message?.role !== 'assistant' ||
            !Array.isArray(obj.message.content) || obj.message.content.length)
          throw Error('Expected one new assistant message')
        started = true
        break
      case 'content_block_start': {
        const content = obj.content_block
        if (!started || finishing || block || index !== next ||
            typeof content?.type !== 'string' || !content.type)
          throw Error('Unexpected Messages block start')
        block = content.type === 'text' ? 'text' : 'other'
        if (block === 'text' && content.text !== '')
          throw Error('Expected an empty text block before deltas')
        break
      }
      case 'content_block_delta':
        if (!block || index !== next || typeof delta?.type !== 'string' || !delta.type)
          throw Error('Unexpected Messages block delta')
        if (delta.type === 'text_delta') {
          if (block !== 'text' || typeof delta.text !== 'string')
            throw Error('Malformed Messages text delta')
          return {text:delta.text}
        }
        break
      case 'content_block_stop':
        if (!block || index !== next) throw Error('Unexpected Messages block end')
        block = null
        next++
        break
      case 'message_delta':
        if (!started || block || !delta || typeof delta !== 'object' || Array.isArray(delta))
          throw Error('Unexpected Messages update')
        finishing = true
        if (delta.stop_reason != null) {
          if (!['end_turn','stop_sequence','tool_use'].includes(delta.stop_reason) ||
              (reason && reason !== delta.stop_reason))
            throw Error('Messages response did not complete normally')
          reason = delta.stop_reason
        }
        break
      case 'message_stop':
        if (!reason || block) throw Error('Incomplete Messages response')
        return {done:true}
      // Pings and future event types do not advance the message state.
    }
    return {}
  }
}

// A UI message can interleave text parts with tool calls, reasoning, and
// application data. Retain only the IDs of currently open text parts.
function uiText(obj, open) {
  const {type, id} = obj
  if (typeof type !== 'string' || !type) throw Error('Malformed UI message event')
  if (type === 'error' || type === 'abort') throw Error('UI message did not complete')
  if (type === 'finish') {
    // UI parts carry an optional string. A provider-level object such as
    // {unified:'length'} would otherwise slip past the cutoff check.
    const reason = obj.finishReason
    if (['error','interrupted','length','content-filter'].includes(reason))
      throw Error('UI message did not complete')
    if (reason !== undefined && !['stop','tool-calls','other'].includes(reason))
      throw Error('Malformed UI finish reason')
    return
  }
  if (type === 'reset-step') throw Error('UI step resets require a new recording')
  if (type !== 'text-start' && type !== 'text-delta' && type !== 'text-end') return
  if (typeof id !== 'string' || id.length > 1024) throw Error('Invalid UI text part ID')
  if (type === 'text-start') {
    if (open.has(id)) throw Error('Duplicate UI text part')
    if (open.size >= 256) throw Error('Too many concurrent UI text parts')
    open.add(id)
  } else if (!open.has(id)) {
    throw Error('Missing UI text part start')
  } else if (type === 'text-end') {
    open.delete(id)
  } else {
    if (typeof obj.delta !== 'string') throw Error('Malformed UI text delta')
    return obj.delta
  }
}

export function formatOf(contentType) {
  const mime = (contentType || '').split(';', 1)[0].trim().toLowerCase()
  if (mime === 'text/event-stream') return 'sse'
  if (mime === 'application/x-ndjson' || mime === 'application/ndjson') return 'ndjson'
  throw Error('Expected SSE or NDJSON')
}

// Read an existing app response. Request bodies vary by app, so this adapter
// never issues its own request or assumes a Chat Completions payload.
export async function captureUIMessage(response, start = performance.now(), onText) {
  try {
    if (!response.ok) throw Error('HTTP ' + response.status)
    if (response.headers.get('x-vercel-ai-ui-message-stream') !== 'v1' ||
        formatOf(response.headers.get('content-type')) !== 'sse') {
      throw Error('Expected AI SDK UI message stream v1')
    }
  } catch (error) {
    await response.body?.cancel().catch(() => {})
    throw error
  }
  return capture(response.body, 'ai-sdk', start, onText)
}

// Timestamp the decoded block that completes a record. Do not charge JSON
// parsing time to additional events already present in the same block.
// An optional synchronous observer receives visible deltas as they are parsed.
// The returned trace still contains only timings and lengths.
export async function capture(body, format, start = performance.now(), onText) {
  if (!body) throw Error('Missing stream body')
  const readEvent = format === 'responses' ? responsesReader() : format === 'messages' ? messagesReader() : null
  const chat = format === 'sse' ? chatReader() : null
  const uiParts = format === 'ai-sdk' ? new Set() : null
  const sse = !!(chat || readEvent || uiParts)
  if (!sse && format !== 'ndjson') throw Error('Unsupported stream format')
  const events = []
  let observed = 0
  let done = false
  let eventType = ''

  function record(raw) {
    if ((chat || uiParts) && raw.trim() === '[DONE]') {
      chat?.end()
      if (uiParts?.size) throw Error('Unclosed UI text part')
      done = true
      return
    }
    const obj = parseRecord(raw)
    let text, points
    if (uiParts) {
      text = uiText(obj, uiParts)
    } else if (readEvent) {
      const event = readEvent(obj, eventType)
      text = event.text
      points = event.size
      done = event.done === true
    } else if (chat) {
      text = chat.text(obj)
    } else {
      text = ollamaText(obj)
      done = obj.done === true
    }
    if (typeof text === 'string' && text.length) {
      if (events.length >= MAX_CHUNKS) throw Error('Trace exceeds 50,000 visible chunks')
      if (!Number.isSafeInteger(observed) || observed < 0 || observed > 86400000)
        throw Error('Expected a start time within the past 24 hours')
      events.push([observed, points ?? countPoints(text)])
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
