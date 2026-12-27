// One recorder per response, started in the request handler. Call mark()
// after each write with only the visible text carried by that write.
// No socket, file or payload is retained. Inspect failures after streaming.
export function createWriteRecorder(now = () => performance.now()) {
  const events = []
  let failure, finished = false

  function invalidate(message) {
    events.length = 0
    failure = message
    return false
  }

  function timestamp() {
    try {
      const value = now()
      if (Number.isFinite(value)) return value
    } catch {
      // Clock errors can include application data.
    }
    invalidate('Expected a finite clock reading in milliseconds.')
  }
  const start = timestamp()
  let previous = start

  function mark(text) {
    if (failure || finished) return false
    if (typeof text !== 'string') return invalidate('Expected a string of visible text.')
    if (!text) return true
    const current = timestamp()
    if (failure) return false
    const elapsed = current-start
    if (current < previous || elapsed > 86400000)
      return invalidate('Expected a monotonic clock and a session of at most 24 hours.')
    if (events.length >= 50000) return invalidate('Trace exceeds 50,000 writes.')
    let count = 0
    for (const point of text) {
      const code = point.codePointAt(0)
      if (code >= 0xd800 && code <= 0xdfff)
        return invalidate('Keep Unicode code points intact across writes.')
      if (++count > 10000000) return invalidate('Write exceeds 10 million code points.')
    }
    previous = current
    events.push([Math.round(elapsed),count])
    return true
  }

  function finish() {
    if (failure) throw Error(failure)
    if (finished) throw Error('Recording already finished.')
    finished = true
    if (!events.length) throw Error('No visible text written.')
    return {version:1,events}
  }
  return {mark,finish}
}
