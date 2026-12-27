import {parseArgs} from 'node:util'
import {readRecording} from './read-recording.js'
import reporting from './shared/report.js'

const usage = `Usage: node report.js FILE [--json | --markdown] [--at-ms N] [limits]
Use - for standard input. Limits are inclusive, in whole milliseconds.
Inspect all events through N ms with --at-ms. Limits still check the full trace.
Use --markdown for a GitHub issue or --json for structured output.

  --max-first-ms N         Start to first visible receipt
  --max-first-commit-ms N  Start to first DOM write (paired only)
  --max-gap-ms N           Longest gap between receipts
  --max-commit-gap-ms N    Longest gap between DOM commits (paired only)
  --max-ui-p95-ms N        Receipt-to-commit p95 by code point (paired only)
  --max-ui-wait-ms N       Longest receipt-to-commit wait (paired only)

Exit 0: pass or no limits. Exit 1: limit exceeded.
Exit 2: bad input, bad arguments or unavailable requested metric.`

const limits = {
  'max-first-ms': r => r.received.firstMs,
  'max-first-commit-ms': r => r.committed?.firstMs,
  'max-gap-ms': r => r.received.maxGapMs,
  'max-commit-gap-ms': r => r.committed?.maxGapMs,
  'max-ui-p95-ms': r => r.ui?.p95Ms,
  'max-ui-wait-ms': r => r.ui?.maxMs
}

function argumentsForReport() {
  const options = {json:{type:'boolean'},markdown:{type:'boolean'},'at-ms':{type:'string',multiple:true}}
  for (const key of Object.keys(limits)) options[key] = {type:'string', multiple:true}
  let args
  try {
    args = parseArgs({options, allowPositionals:true})
  } catch {
    throw Error('Invalid arguments. Run node report.js --help.')
  }
  const {values, positionals} = args
  if (positionals.length !== 1) throw Error(usage)
  if (values.json && values.markdown) throw Error('Choose either --json or --markdown.')
  function milliseconds(name) {
    if (!values[name]) return
    const [value] = values[name]
    if (values[name].length > 1 || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
      throw Error(`Expected one nonnegative integer for --${name}.`)
    return Number(value)
  }
  const checks = []
  for (const [name, measure] of Object.entries(limits)) {
    const limitMs = milliseconds(name)
    if (limitMs !== undefined) checks.push({name, measure, limitMs})
  }
  return {file:positionals[0], json:values.json, markdown:values.markdown, checks, atMs:milliseconds('at-ms')}
}

function display(result) {
  const ms = value => value === null ? 'n/a' : value + ' ms'
  const count = (n,label) => n+' '+label+(n === 1 ? '' : 's')
  const amounts = t => count(t.chunks,'chunk')+' · '+count(t.codePoints,'code point')
  const line = (label, t) =>
    `${label}  ${amounts(t)} · first ${ms(t.firstMs)} · last ${ms(t.lastMs)} · max gap ${ms(t.maxGapMs)}`
  const lines = [line('Receipt',result.received)]
  if (result.ui) {
    const {p95Ms,maxMs,peakCodePoints,nonemptyMs} = result.ui
    const {receiptMs,waitMs,commitMs} = result.firstWrite
    lines.push(line('Commit ',result.committed),
      `First DOM write at ${ms(commitMs)} · ${ms(receiptMs)} to first receipt + ${ms(waitMs)} in the app`,
      `UI wait  p95 ${ms(p95Ms)} · max ${ms(maxMs)} · peak backlog ${count(peakCodePoints,'code point')} · nonempty ${ms(nonemptyMs)}`)
  }
  if (result.domGap) {
    const g = result.domGap
    lines.push(`DOM gap  ${ms(g.startMs)} to ${ms(g.endMs)} · text waiting for ${ms(g.nonemptyMs)} of ${ms(g.durationMs)}`,
      `         Code points · ${g.waitingAtStartCodePoints} waiting at start · ${g.receivedInsideCodePoints} received inside · ${g.receivedAtEndCodePoints} received at end`)
  }
  if (result.at) {
    const {timeMs,received,committed,waitingCodePoints,oldestWaitMs} = result.at
    lines.push(`At ${ms(timeMs)}`,`  Received   ${amounts(received)} · last ${ms(received.lastMs)}`)
    if (committed) lines.push(
      `  Committed  ${amounts(committed)} · last ${ms(committed.lastMs)}`,
      `  Waiting    ${count(waitingCodePoints,'code point')} · oldest wait ${ms(oldestWaitMs)}`)
  }
  for (const {name, actualMs, limitMs, status} of result.checks) {
    lines.push(`${status.toUpperCase()}  --${name} ${limitMs} · observed ${ms(actualMs)}`)
  }
  return lines.join('\n')
}

if (process.argv.length === 3 && process.argv[2] === '--help') {
  console.log(usage)
} else {
  try {
    const args = argumentsForReport()
    const result = reporting.createReport(await readRecording(args.file), args.checks, args.atMs)
    console.log(args.json ? JSON.stringify(result) : args.markdown ? reporting.reportMarkdown(result) : display(result))
    process.exitCode = {pass:0, unchecked:0, fail:1, unavailable:2}[result.status]
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
