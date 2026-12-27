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
