function summarize(trace) {
  if(trace?.version!==1 || !Array.isArray(trace.events) || !trace.events.length || trace.events.length>50000)
    throw Error('Expected a v1 trace with 1–50,000 events.')
  let previous=0, total=0, gap=null, from=0
  const events=[]
  // One cumulative count per event. Traces can exceed 32-bit totals.
  const ends = new Float64Array(trace.events.length)
  for(const item of trace.events) {
    if(!Array.isArray(item)||item.length!==2) throw Error('Expected [milliseconds, code points].')
    const [time,size]=item
    if(!Number.isSafeInteger(time)||time<previous||time>86400000||!Number.isSafeInteger(size)||size<1||size>10000000)
      throw Error('Invalid size or unordered timestamp.')
    if(events.length && (gap===null || time-previous>gap)) {gap=time-previous;from=previous}
    previous=time
    total+=size
    ends[events.length]=total
    events.push([time,size])
  }
  function through(timeMs) {
    const chunks = arrivalsAt(events,timeMs)
    return {chunks,codePoints:chunks ? ends[chunks-1] : 0,lastMs:chunks ? events[chunks-1][0] : null}
  }
  // Locate an event by zero-based text offset. Multiple events can share
  // a timestamp, so the timestamp alone cannot recover the batch size.
  function eventAtOffset(offset) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= total) return
    let left = 0, right = ends.length
    while (left < right) {
      const mid = (left + right) >>> 1
      if (ends[mid] <= offset) left = mid + 1
      else right = mid
    }
    return events[left]
  }
  const timeAtOffset = offset => eventAtOffset(offset)?.[0]
  const batchSizeAtOffset = offset => eventAtOffset(offset)?.[1]
  return {events,first:events[0][0],end:previous,total,gap,from,through,timeAtOffset,batchSizeAtOffset}
}

// Upper bound includes every event in a burst at the cursor's timestamp.
function arrivalsAt(events, time, column = 0) {
  let left = 0, right = events.length
  while (left < right) {
    const mid = (left + right) >>> 1
    if (events[mid][column] <= time) left = mid + 1
    else right = mid
  }
  return left
}

// Overlapping strokes cover the same vertical interval. Preserve the tallest
// stroke per logical pixel at high density, never the sum of their lengths.
function plotEvents(events, pixels, duration) {
  if (events.length <= pixels) return events
  const columns = []
  let last = -1
  for (const event of events) {
    const col = Math.round(event[0] * pixels / duration)
    if (col !== last) {
      columns.push(event)
      last = col
    } else if (event[1] > columns[columns.length - 1][1]) {
      columns[columns.length - 1] = event
    }
  }
  return columns
}

// Match text by code-point offset. Each step consumes at least one event,
// even if a UI batch contains many receipts or spans a partial receipt.
function analyzePair(pair) {
  if (pair?.version !== 1 || pair.kind !== 'receipt-commit')
    throw Error('Expected a receipt-commit pair')
  const traces = [pair.received, pair.committed].map(events => summarize({version:1, events}))
  const [a, b] = traces
  if (a.total !== b.total) throw Error('Receipt and commit totals do not match')
  const distribution = new Map()
  // Sample evenly across text offsets, never by chunk count. Reserve the
  // longest wait's own interval for that example, even if it is one symbol.
  const flow = []
  const count = Math.min(128, a.total)
  let offset = 0, worstOffset = 0, worst = null
  let i = 0, j = 0, usedA = 0, usedB = 0
  while (i < a.events.length) {
    const [receipt, n] = a.events[i]
    const [commit, m] = b.events[j]
    const delay = commit - receipt
    if (delay < 0) throw Error('Cannot commit text before receipt')
    const size = Math.min(n - usedA, m - usedB)
    if (!worst || delay > worst[1] - worst[0]) {
      worstOffset = offset
      worst = [receipt,commit]
    }
    offset += size
    while (flow.length < count && Math.floor((flow.length+0.5)*a.total/count) < offset) {
      flow.push([receipt,commit])
    }
    distribution.set(delay, (distribution.get(delay) || 0) + size)
    usedA += size
    usedB += size
    if (usedA === n) { i++; usedA = 0 }
    if (usedB === m) { j++; usedB = 0 }
  }
  flow[Math.floor(worstOffset*count/a.total)] = worst
  const delays = [...distribution.keys()].sort((x,y) => x-y)
  let rank = Math.ceil(a.total * 95 / 100)
  const p95 = delays.find(delay => (rank -= distribution.get(delay)) <= 0)

  // A single step per millisecond prevents same-ms commits creating a
  // phantom peak. An empty series means nothing ever waited a whole ms.
  const steps = []
  let pending = 0, peak = 0, at = 0, nonemptyMs = 0, last = 0
  i = 0
  j = 0
  while (i < a.events.length || j < b.events.length) {
    const time = Math.min(a.events[i]?.[0] ?? Infinity, b.events[j]?.[0] ?? Infinity)
    if (pending) nonemptyMs += time - last
    last = time
    const before = pending
    while (a.events[i]?.[0] === time) pending += a.events[i++][1]
    while (b.events[j]?.[0] === time) pending -= b.events[j++][1]
    if (pending !== before) steps.push([time,pending])
    if (pending > peak) { peak = pending; at = time }
  }
  const backlogAt = t => steps[arrivalsAt(steps,t)-1]?.[1] ?? 0
  function snapshot(timeMs) {
    const received = a.through(timeMs)
    const committed = b.through(timeMs)
    const waitingCodePoints = received.codePoints - committed.codePoints
    // FIFO means the next uncommitted position is the oldest waiting one.
    const oldestWaitMs = waitingCodePoints ? timeMs-a.timeAtOffset(committed.codePoints) : null
    return {timeMs,received,committed,waitingCodePoints,oldestWaitMs}
  }
  return {traces, flow, p95, max:delays.at(-1), peak, at, nonemptyMs, steps, backlogAt,snapshot}
}

// Dense step plots need the extrema AND the final state of each pixel
// column. Keeping only the maximum can hide a flush or invent a long wait.
function plotSteps(steps, pixels, duration) {
  if (steps.length <= pixels) return steps
  const reduced = []
  const column = index => Math.floor(steps[index][0] * pixels / duration)
  for (let start = 0; start < steps.length;) {
    let min = start, max = start, end = start
    const x = column(start)
    while (end + 1 < steps.length && column(end + 1) === x) {
      end++
      if (steps[end][1] < steps[min][1]) min = end
      if (steps[end][1] > steps[max][1]) max = end
    }
    reduced.push(steps[start])
    for (const k of [Math.min(min,max), Math.max(min,max)]) {
      if (k !== start && k !== end) reduced.push(steps[k])
    }
    if (end !== start) reduced.push(steps[end])
    start = end + 1
  }
  return reduced
}

// Both consumers use the same schema checks. Never include a JSON parser's
// context excerpt in an error, since a trace may contain private metadata.
function parseRecording(input) {
  const bytes = input.byteLength
  if (bytes > 4000000) throw Error('File exceeds 4 MB.')
  let raw
  try {
    raw = new TextDecoder('utf-8', {fatal:true}).decode(input)
  } catch {
    throw Error('Invalid UTF-8.')
  }
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw Error('Invalid JSON.')
  }
  if (data?.kind === 'receipt-commit') return {pair:analyzePair(data)}
  if (bytes > 2000000) throw Error('Single trace exceeds 2 MB.')
  return {trace:summarize(data)}
}

// A classic script works via file://. Node imports the same file as CommonJS.
if (typeof module !== 'undefined') {
  module.exports = {summarize, arrivalsAt, plotEvents, analyzePair, plotSteps, parseRecording}
}
