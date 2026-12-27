// Both tracks use the same clock. The first code point must be part of
// the first write, even when a single write drains several arrivals.
function firstWrite(pair) {
  const [{first:receiptMs},{first:commitMs}] = pair.traces
  return {receiptMs,waitMs:commitMs - receiptMs,commitMs}
}

// At millisecond resolution, arrivals at the next write are ambiguous.
// Keep them separate from text known to have arrived during the gap.
function longestDomGap(pair) {
  const [received, committed] = pair.traces
  const {gap:durationMs, from:startMs} = committed
  if (!durationMs) return null
  const endMs = startMs + durationMs
  const start = received.through(startMs).codePoints
  const beforeEnd = received.through(endMs - 1).codePoints
  const waitingAtStartCodePoints = pair.backlogAt(startMs)
  const receivedInsideCodePoints = beforeEnd - start
  const receivedAtEndCodePoints = received.through(endMs).codePoints - beforeEnd
  // Without any writes inside this interval the queue can only grow.
  const nonemptyMs = waitingAtStartCodePoints ? durationMs
    : receivedInsideCodePoints ? endMs - received.timeAtOffset(start) : 0
  return {startMs,endMs,durationMs,waitingAtStartCodePoints,receivedInsideCodePoints,
    receivedAtEndCodePoints,nonemptyMs}
}

function track(t) {
  return {
    chunks:t.events.length, codePoints:t.total, firstMs:t.first, lastMs:t.end,
    maxGapMs:t.gap, gapStartMs:t.gap ? t.from : null
  }
}

function createReport({trace, pair}, checks = [], atMs) {
  const result = {
    version:1, kind:pair ? 'receipt-commit' : 'single',
    received:track(pair ? pair.traces[0] : trace)
  }
  if (pair) {
    result.committed = track(pair.traces[1])
    result.firstWrite = firstWrite(pair)
    result.domGap = longestDomGap(pair)
    result.ui = {
      p95Ms:pair.p95, maxMs:pair.max, peakCodePoints:pair.peak,
      peakAtMs:pair.peak ? pair.at : null, nonemptyMs:pair.nonemptyMs
    }
  }
  if (atMs !== undefined) {
    const end = (result.committed || result.received).lastMs
    if (atMs > end) throw Error('--at-ms exceeds the recording duration.')
    result.at = pair ? pair.snapshot(atMs) : {timeMs:atMs,received:trace.through(atMs)}
  }
  result.checks = checks.map(({name,measure,limitMs}) => {
    const actualMs = measure(result) ?? null
    const status = actualMs === null ? 'unavailable' : actualMs > limitMs ? 'fail' : 'pass'
    return {name, limitMs, actualMs, status}
  })
  const states = new Set(result.checks.map(check => check.status))
  result.status = states.has('unavailable') ? 'unavailable' : states.has('fail') ? 'fail' : checks.length ? 'pass' : 'unchecked'
  return result
}

// Only measurements and known CLI options enter the document. Never include
// the original file name, input object or command line.
function reportMarkdown(result) {
  const ms = value => value === null ? 'n/a' : value + ' ms'
  const points = n => n + (n === 1 ? ' code point' : ' code points')
  const lines = ['## Streamprint timing report','']
  const g = result.domGap
  if (g) {
    lines.push(`The longest gap between DOM writes was **${ms(g.durationMs)}** (${ms(g.startMs)} to ${ms(g.endMs)}). ` +
      `The app had text waiting for **${ms(g.nonemptyMs)}** of that interval.`, '',
      '| Text during that gap | Code points |','| --- | ---: |',
      `| Waiting after all events at ${ms(g.startMs)} | ${g.waitingAtStartCodePoints} |`,
      `| Received strictly between the two timestamps | ${g.receivedInsideCodePoints} |`,
      `| Received at ${ms(g.endMs)} | ${g.receivedAtEndCodePoints} |`, '')
  }
  const row = (label,t) =>
    `| ${label} | ${t.chunks} | ${t.codePoints} | ${ms(t.firstMs)} | ${ms(t.lastMs)} | ${ms(t.maxGapMs)} |`
  lines.push('### Full recording','',
    '| Track | Updates | Code points | First | Last | Longest gap |',
    '| --- | ---: | ---: | ---: | ---: | ---: |', row('Receipt',result.received))
  if (result.ui) {
    const {p95Ms,maxMs,peakCodePoints,nonemptyMs} = result.ui
    const {receiptMs,waitMs,commitMs} = result.firstWrite
    lines.push(row('DOM write',result.committed),'',
      `First DOM write at **${ms(commitMs)}** · ${ms(receiptMs)} to first receipt + ${ms(waitMs)} in the app`, '',
      `Receipt to DOM write per code point · p95 ${ms(p95Ms)} · max ${ms(maxMs)}`, '',
      `Queue · peak of ${points(peakCodePoints)} · nonempty for ${ms(nonemptyMs)}`)
  }
  const command = ['node report.js trace.json --markdown']
  if (result.at) {
    const {timeMs,received,committed,waitingCodePoints,oldestWaitMs} = result.at
    const snapshotRow = (label,t) => `| ${label} | ${t.chunks} | ${t.codePoints} | ${ms(t.lastMs)} |`
    lines.push('',`### Through ${ms(timeMs)}`,'',
      '| Track | Updates | Code points | Last |','| --- | ---: | ---: | ---: |',
      snapshotRow('Receipt',received))
    if (committed) lines.push(snapshotRow('DOM write',committed),'',
      `Waiting · ${points(waitingCodePoints)} · oldest wait ${ms(oldestWaitMs)}`)
    command.push(`--at-ms ${timeMs}`)
  }
  if (result.checks.length) {
    lines.push('',`### Checks · ${result.status.toUpperCase()}`,'',
      '| Check | Limit | Observed | Result |','| --- | ---: | ---: | --- |')
    for (const {name,limitMs,actualMs,status} of result.checks) {
      lines.push(`| \`--${name}\` | ${ms(limitMs)} | ${ms(actualMs)} | ${status.toUpperCase()} |`)
      command.push(`--${name} ${limitMs}`)
    }
  }
  lines.push('', '### Reproduce', '',
    'Run from the Streamprint repository with a local copy of the same recording saved as `trace.json`.',
    '', '```sh', command.join(' '), '```')
  return lines.join('\n')
}

if (typeof module !== 'undefined') module.exports = {createReport, reportMarkdown}
