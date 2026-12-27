function summarize(trace) {
  if(trace?.version!==1 || !Array.isArray(trace.events) || !trace.events.length || trace.events.length>50000)
    throw Error('Expected a v1 trace with 1–50,000 events.')
  let previous=0, total=0, gap=null, from=0
  const events=[]
  for(const item of trace.events) {
    if(!Array.isArray(item)||item.length!==2) throw Error('Expected [milliseconds, code points].')
    const [time,size]=item
    if(!Number.isSafeInteger(time)||time<previous||time>86400000||!Number.isSafeInteger(size)||size<1||size>10000000)
      throw Error('Invalid size or unordered timestamp.')
    if(events.length && (gap===null || time-previous>gap)) {gap=time-previous;from=previous}
    previous=time
    total+=size
    events.push([time,size])
  }
  return {events,first:events[0][0],end:previous,total,gap,from}
}

// Upper bound includes every event in a burst at the cursor's timestamp.
function arrivalsAt(events, time) {
  let left = 0, right = events.length
  while (left < right) {
    const mid = (left + right) >>> 1
    if (events[mid][0] <= time) left = mid + 1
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
  let i = 0, j = 0, usedA = 0, usedB = 0
  while (i < a.events.length) {
    const [receipt, n] = a.events[i]
    const [commit, m] = b.events[j]
    const delay = commit - receipt
    if (delay < 0) throw Error('Cannot commit text before receipt')
    const size = Math.min(n - usedA, m - usedB)
    distribution.set(delay, (distribution.get(delay) || 0) + size)
    usedA += size
    usedB += size
    if (usedA === n) { i++; usedA = 0 }
    if (usedB === m) { j++; usedB = 0 }
  }
  const delays = [...distribution.keys()].sort((x,y) => x-y)
  let rank = Math.ceil(a.total * 95 / 100)
  const p95 = delays.find(delay => (rank -= distribution.get(delay)) <= 0)

  // Backlog is measured after all events in a millisecond, so same-ms
  // commits never inflate it. Prefix sums also keep scrubbing logarithmic.
  const prefix = traces.map(({events}) => {
    const counts = [0]
    for (const [,size] of events) counts.push(counts.at(-1) + size)
    return counts
  })
  const backlogAt = t => prefix[0][arrivalsAt(a.events,t)] - prefix[1][arrivalsAt(b.events,t)]
  let peak = 0, at = 0, commits = 0
  for (let k = 0; k < a.events.length; k++) {
    const time = a.events[k][0]
    if (a.events[k+1]?.[0] === time) continue
    while (commits < b.events.length && b.events[commits][0] <= time) commits++
    const pending = prefix[0][k+1] - prefix[1][commits]
    if (pending > peak) { peak = pending; at = time }
  }
  return {traces, p95, max:delays.at(-1), peak, at, backlogAt}
}
