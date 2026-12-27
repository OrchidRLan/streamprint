import {parseArgs} from 'node:util'
import {readRecording} from './read-recording.js'
import {alignStages} from './shared/align.js'
import {alignmentPrint} from './shared/alignment-print.js'

const usage = `Usage: node align.js WRITES APP [--point N] [--json | --svg]
WRITES is a single trace of server writes. APP is a receipt trace or a
receipt-commit pair for the same unchanged text. Use - for one input.
--point selects a Unicode code point, starting at 1. The default picks
the largest absolute receipt shift or UI wait. Ties use the first point.
Receipt shift compares elapsed times since the first code point on each
clock. It excludes startup and cannot measure one-way network latency.`

function options() {
  let args
  try {
    args = parseArgs({allowPositionals:true,options:{
      point:{type:'string',multiple:true},json:{type:'boolean'},svg:{type:'boolean'}
    }})
  } catch {
    throw Error('Invalid arguments. Run node align.js --help.')
  }
  const {positionals,values:{point,json,svg}} = args
  if (positionals.length !== 2 || positionals.every(path=>path==='-') || (json && svg))
    throw Error(usage)
  if (point && (point.length !== 1 || !/^\d+$/.test(point[0]) ||
      !Number.isSafeInteger(+point[0]) || +point[0] < 1))
    throw Error('Expected one positive integer for --point.')
  return {paths:positionals,point:point ? +point[0] : undefined,json,svg}
}

function display({codePoints,minShift,maxShift,lastShiftMs,maxWait,selected}) {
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
  return lines.join('\n')
}

if (process.argv.length === 3 && process.argv[2] === '--help') {
  console.log(usage)
} else {
  try {
    const {paths,point,json,svg} = options()
    const {trace:writer} = await readRecording(paths[0])
    if (!writer) throw Error('Use a single trace for server writes.')
    const {summary,bins,inspect} = alignStages(writer,await readRecording(paths[1]),svg ? 256 : 0)
    const result = {...summary,selected:inspect(point)}
    if (svg) process.stdout.write(alignmentPrint(result,bins))
    else console.log(json ? JSON.stringify(result) : display(result))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
