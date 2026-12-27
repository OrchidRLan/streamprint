// Match unchanged text by cumulative code-point position. Each elapsed
// duration comes from ONE clock. The offset between clocks is irrelevant.
function alignStages(writer,{trace,pair},columns = 0) {
  if (!writer) throw Error('Use a single trace for server writes.')
  const [receipt,dom] = pair ? pair.traces : [trace]
  const total = writer.total
  if (receipt.total !== total) throw Error('Server and app code point totals differ.')
  if (!Number.isInteger(columns) || columns < 0 || columns > 4096)
    throw Error('Expected 0 to 4096 chart columns.')
  const count = Math.min(columns,total)
  const bins = Array.from({length:count},()=>({low:Infinity,high:-Infinity,wait:0}))
  const tracks = dom ? [writer,receipt,dom] : [writer,receipt]

  // The times are constant between consecutive chunk boundaries across
  // all tracks. Visit each boundary once, even for very large text batches.
  const indices = tracks.map(()=>0)
  const ends = tracks.map(track=>track.events[0][1])
  let minShift, maxShift, maxWait, lastShiftMs, focus = 1, magnitude = -1
  for (let start=0; start<total;) {
    const end = Math.min(...ends)
    const sent = writer.events[indices[0]][0]
    const received = receipt.events[indices[1]][0]
    const shift = (received-receipt.first) - (sent-writer.first)
    const wait = dom ? dom.events[indices[2]][0]-received : 0
    const point = start+1
    if (!minShift || shift < minShift.ms) minShift = {point,ms:shift}
    if (!maxShift || shift > maxShift.ms) maxShift = {point,ms:shift}
    if (dom && (!maxWait || wait > maxWait.ms)) maxWait = {point,ms:wait}
    lastShiftMs = shift
    const size = Math.max(Math.abs(shift),wait)
    if (size > magnitude) {
      magnitude = size
      focus = point
    }
    if (count) {
      const last = Math.floor((end-1)*count/total)
      for (let b=Math.floor(start*count/total); b<=last; b++) {
        const bin = bins[b]
        bin.low = Math.min(bin.low,shift)
        bin.high = Math.max(bin.high,shift)
        bin.wait = Math.max(bin.wait,wait)
      }
    }
    if (end === total) break
    for (let i=0; i<tracks.length; i++) {
      if (ends[i] === end) ends[i] += tracks[i].events[++indices[i]][1]
    }
    start = end
  }

  function inspect(point = focus) {
    if (!Number.isSafeInteger(point) || point < 1 || point > total)
      throw Error('Choose a code point between 1 and the text length.')
    const serverElapsedMs = writer.timeAtOffset(point-1)-writer.first
    const received = receipt.timeAtOffset(point-1)
    const receiptElapsedMs = received-receipt.first
    const value = {point,serverElapsedMs,receiptElapsedMs,shiftMs:receiptElapsedMs-serverElapsedMs}
    if (dom) value.uiWaitMs = dom.timeAtOffset(point-1)-received
    return value
  }

  const summary = {version:1,kind:'stage-alignment',basis:'first-code-point',codePoints:total,
    minShift,maxShift,lastShiftMs}
  if (dom) summary.maxWait = maxWait
  return {summary,bins,inspect}
}

if (typeof module !== 'undefined') module.exports = {alignStages}
