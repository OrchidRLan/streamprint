import {parseArgs} from 'node:util'
import {readRecording} from './read-recording.js'
import {alignStages} from './shared/align.js'
import {alignmentPrint} from './shared/alignment-print.js'

const usage = `Usage: node align.js WRITES APP [--point N] [--json | --svg] [limits]
WRITES is a single trace of server writes. APP is a receipt trace or a
receipt-commit pair for the same unchanged text. Use - for one input.
--point selects a Unicode code point, starting at 1. The default picks
the largest absolute receipt shift or UI wait. Ties use the first point.
Receipt shift compares elapsed times since the first code point on each
clock. It excludes startup and cannot measure one-way network latency.

  --max-abs-shift-ms N  Largest absolute receipt shift in either direction
  --max-ui-wait-ms N    Longest receipt-to-DOM wait (paired APP only)

Limits apply to all positions, including with --point. Use whole milliseconds.
Equality passes. Use text or --json for checks. Export --svg separately.
Exit 0 for pass or no limits, 1 for exceeded, 2 for unavailable or invalid.`

const shiftLimit = 'max-abs-shift-ms'
const waitLimit = 'max-ui-wait-ms'

function options() {
  let args
  try {
    args = parseArgs({allowPositionals:true,options:{
      point:{type:'string',multiple:true},json:{type:'boolean'},svg:{type:'boolean'},
      [shiftLimit]:{type:'string',multiple:true},[waitLimit]:{type:'string',multiple:true}
    }})
  } catch {
    throw Error('Invalid arguments. Run node align.js --help.')
  }
  const {positionals,values} = args
  const {point,json,svg} = values
  if (positionals.length !== 2 || positionals.every(path=>path==='-') || (json && svg))
    throw Error(usage)
  if (point && (point.length !== 1 || !/^\d+$/.test(point[0]) ||
      !Number.isSafeInteger(+point[0]) || +point[0] < 1))
    throw Error('Expected one positive integer for --point.')
  const limits = []
  for (const name of [shiftLimit,waitLimit]) {
    const input = values[name]
    if (!input) continue
    if (svg) throw Error('Use text or --json for checks. Export --svg separately.')
    if (input.length !== 1 || !/^\d+$/.test(input[0]) || !Number.isSafeInteger(+input[0]))
      throw Error(`Expected one nonnegative integer for --${name}.`)
    limits.push({name,limitMs:+input[0]})
  }
  return {paths:positionals,point:point ? +point[0] : undefined,json,svg,limits}
}

function checkLimits({minShift,maxShift,maxWait},limits) {
  // Both signed extrema already use the first point of a plateau.
  const [peak] = [minShift,maxShift].sort((a,b)=>Math.abs(b.ms)-Math.abs(a.ms) || a.point-b.point)
  const checks = limits.map(({name,limitMs})=>{
    const value = name === shiftLimit ? peak : maxWait
    if (!value) return {name,limitMs,actualMs:null,point:null,status:'unavailable'}
    const actualMs = Math.abs(value.ms)
    const check = {name,limitMs,actualMs,point:value.point,status:actualMs > limitMs ? 'fail' : 'pass'}
    if (name === shiftLimit) check.shiftMs = value.ms
    return check
  })
  const states = new Set(checks.map(c=>c.status))
  const status = states.has('unavailable') ? 'unavailable' : states.has('fail') ? 'fail' : 'pass'
  return {checks,status}
}

function display({codePoints,minShift,maxShift,lastShiftMs,maxWait,selected,checks=[]}) {
  const signed = n => (n>0 ? '+' : '')+n+' ms'
  const lines = [
    `Code point #${selected.point} of ${codePoints} · elapsed since each track’s first code point`,
    `Server write  ${selected.serverElapsedMs} ms`,
    `App receipt   ${selected.receiptElapsedMs} ms`,
    `Receipt shift ${signed(selected.shiftMs)}`
  ]
  if (maxWait) lines.push(`UI wait       ${selected.uiWaitMs} ms from receipt to DOM write`)
  lines.push('',`Shift · min ${signed(minShift.ms)} at #${minShift.point} · max ${signed(maxShift.ms)} at #${maxShift.point} · final ${signed(lastShiftMs)}`)
  if (maxWait) lines.push(`UI wait · max ${maxWait.ms} ms at #${maxWait.point}`)
  lines.push('Shift excludes startup. It cannot measure one-way latency.')
  for (const {name,limitMs,actualMs,point,shiftMs,status} of checks) {
    const observed = name === shiftLimit ? 'shift '+signed(shiftMs) : 'wait '+actualMs+' ms'
    const detail = point === null ? 'requires a receipt-commit pair' : observed+' at #'+point
    lines.push(`${status.toUpperCase()}  --${name} ${limitMs} · ${detail}`)
  }
  return lines.join('\n')
}

if (process.argv.length === 3 && process.argv[2] === '--help') {
  console.log(usage)
} else {
  try {
    const {paths,point,json,svg,limits} = options()
    const {trace:writer} = await readRecording(paths[0])
    if (!writer) throw Error('Use a single trace for server writes.')
    const {summary,bins,inspect} = alignStages(writer,await readRecording(paths[1]),svg ? 256 : 0)
    const result = {...summary,selected:inspect(point)}
    if (limits.length) {
      Object.assign(result,checkLimits(summary,limits))
      process.exitCode = {pass:0,fail:1,unavailable:2}[result.status]
    }
    if (svg) process.stdout.write(alignmentPrint(result,bins))
    else console.log(json ? JSON.stringify(result) : display(result))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
