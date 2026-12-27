import {createReadStream} from 'node:fs'
import {parseArgs} from 'node:util'
import metrics from './shared/metrics.js'

const usage = `Usage: node report.js FILE [--json] [limits]
Use - for standard input. Limits are inclusive, in whole milliseconds.

  --max-first-ms N      First visible receipt
  --max-gap-ms N        Longest gap between receipts
  --max-commit-gap-ms N Longest gap between DOM commits (paired only)
  --max-ui-p95-ms N     Receipt-to-commit p95 by code point (paired only)
  --max-ui-wait-ms N    Longest receipt-to-commit wait (paired only)

Exit 0: pass or no limits. Exit 1: limit exceeded.
Exit 2: bad input, bad arguments or unavailable requested metric.`

const limits = {
  'max-first-ms': r => r.received.firstMs,
  'max-gap-ms': r => r.received.maxGapMs,
  'max-commit-gap-ms': r => r.committed?.maxGapMs,
  'max-ui-p95-ms': r => r.ui?.p95Ms,
  'max-ui-wait-ms': r => r.ui?.maxMs
}

function argumentsForReport() {
  const options = {json:{type:'boolean'}}
  for (const key of Object.keys(limits)) options[key] = {type:'string', multiple:true}
  let args
  try {
    args = parseArgs({options, allowPositionals:true})
  } catch {
    throw Error('Invalid arguments. Run node report.js --help.')
  }
  const {values, positionals} = args
  if (positionals.length !== 1) throw Error(usage)
  const checks = []
  for (const [name, measure] of Object.entries(limits)) {
    if (!values[name]) continue
    const [value] = values[name]
    if (values[name].length > 1 || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
      throw Error(`Expected one nonnegative integer for --${name}.`)
    checks.push({name, measure, limitMs:Number(value)})
  }
  return {file:positionals[0], json:values.json, checks}
}

async function readRecording(file) {
  const chunks = []
  let size = 0
  try {
    const input = file === '-' ? process.stdin : createReadStream(file)
    for await (const chunk of input) {
      size += chunk.length
      if (size > 4000000) break
      chunks.push(chunk)
    }
  } catch {
    throw Error('Unable to read recording.')
  }
  if (size > 4000000) throw Error('File exceeds 4 MB.')
  return metrics.parseRecording(Buffer.concat(chunks))
}

function track(t) {
  return {
    chunks:t.events.length, codePoints:t.total, firstMs:t.first, lastMs:t.end,
    maxGapMs:t.gap, gapStartMs:t.gap ? t.from : null
  }
}

function report({trace, pair}, checks) {
  const result = {
    version:1, kind:pair ? 'receipt-commit' : 'single',
    received:track(pair ? pair.traces[0] : trace)
  }
  if (pair) {
    result.committed = track(pair.traces[1])
    result.ui = {
      p95Ms:pair.p95, maxMs:pair.max, peakCodePoints:pair.peak,
      peakAtMs:pair.peak ? pair.at : null, nonemptyMs:pair.nonemptyMs
    }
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

function display(result) {
  const ms = value => value === null ? 'n/a' : value + ' ms'
  const line = (label, t) =>
    `${label}  ${t.chunks} chunks · ${t.codePoints} code points · first ${ms(t.firstMs)} · last ${ms(t.lastMs)} · max gap ${ms(t.maxGapMs)}`
  const lines = [line('Receipt',result.received)]
  if (result.ui) {
    const {p95Ms,maxMs,peakCodePoints,nonemptyMs} = result.ui
    lines.push(line('Commit ',result.committed),
      `UI wait  p95 ${ms(p95Ms)} · max ${ms(maxMs)} · peak backlog ${peakCodePoints} code points · nonempty ${ms(nonemptyMs)}`)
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
    const result = report(await readRecording(args.file), args.checks)
    console.log(args.json ? JSON.stringify(result) : display(result))
    process.exitCode = {pass:0, unchecked:0, fail:1, unavailable:2}[result.status]
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
