import {readBytes} from '../read-recording.js'
import {parseArgs} from 'node:util'
import {parseSamples,summarizeSamples} from './soak/samples.js'
import {plotSamples} from './soak/plot.js'

const usage = 'Usage: node tools/soak.js FILE [--json | --svg] [--try-gap-ms N] or node tools/soak.js FILE --relative'
function options() {
  try {
    const {values,positionals} = parseArgs({allowPositionals:true,options:{
      json:{type:'boolean'},relative:{type:'boolean'},svg:{type:'boolean'},
      'try-gap-ms':{type:'string',multiple:true}
    }})
    const limits = values['try-gap-ms']
    if (positionals.length!==1 || [values.json,values.relative,values.svg].filter(Boolean).length>1)
      throw Error()
    if (limits && (values.relative || limits.length!==1 || !/^\d+$/.test(limits[0]) || Number(limits[0])>86400000))
      throw Error()
    return {file:positionals[0],...values,limitMs:limits ? Number(limits[0]) : undefined}
  } catch {
    throw Error(usage)
  }
}

try {
  const {file,relative,json,svg,limitMs} = options()
  const rows = parseSamples(await readBytes(file))
  const stats = summarizeSamples(rows,limitMs)
  if (relative) console.log(rows.map(row=>JSON.stringify(row)).join('\n'))
  else if (json) console.log(JSON.stringify(stats))
  else if (svg) console.log(plotSamples(rows,stats))
  else {
    console.log(rows.length+' pairs · '+stats.spanMs+' ms between first and last completion')
    console.log('Median interval · '+(stats.medianIntervalMs===null ? 'n/a' : stats.medianIntervalMs+' ms'))
    console.log('Intervals above twice the median · '+(stats.breaks?.length ?? 'n/a'))
    for (const gap of stats.breaks ?? []) console.log('  After run '+gap.afterRun+' · '+gap.intervalMs+' ms')
    for (const [name,d] of [['Steady SSE',stats.steadyGapMs],['Held NDJSON',stats.bufferedGapMs]])
      console.log(name+' · longest gap per run (ms) · min '+d.min+' · p50 '+d.p50+' · p95 '+d.p95+
        ' · p99 '+d.p99+' · max '+d.max+' (first at run '+d.firstMaxRun+')')
    if (stats.trialLimit) {
      const {steadyOver,bufferedOver} = stats.trialLimit
      console.log('Over '+limitMs+' ms · steady '+steadyOver+'/'+stats.runs+' · held '+bufferedOver+'/'+stats.runs)
    }
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
