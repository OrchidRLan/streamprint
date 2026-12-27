// Load as a classic script. Use one recorder per append-only text stream.
function createStreamprint(now = () => performance.now()) {
  const start = now()
  const received = []
  const committed = []
  let previous = 0
  let pending = 0
  let finished = false

  function add(track, delta) {
    if (finished) throw Error('Recording already finished')
    if (typeof delta !== 'string') throw Error('Expected a text delta')
    if (!delta.length) return
    const time = Math.round(now() - start)
    if (!Number.isSafeInteger(time) || time < previous || time > 86400000)
      throw Error('Expected a monotonic clock and a session under 24 hours')
    if (track.length >= 50000) throw Error('Trace exceeds 50,000 events')
    let size = 0
    for (const point of delta) {
      const code = point.codePointAt(0)
      if (code >= 0xd800 && code <= 0xdfff) throw Error('Keep Unicode code points intact across deltas')
      if (++size > 10000000) throw Error('Text delta exceeds 10 million code points')
    }
    if (track === committed && size > pending) throw Error('Cannot commit text before receipt')
    pending += track === received ? size : -size
    track.push([time, size])
    previous = time
  }

  return {
    receive(delta) { add(received, delta) },
    commit(delta) { add(committed, delta) },
    finish() {
      if (!received.length) throw Error('No visible text received')
      if (pending) throw Error('Uncommitted text remains')
      finished = true
      return {version:1, kind:'receipt-commit', received, committed}
    }
  }
}
