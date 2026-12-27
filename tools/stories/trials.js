// Repeatable comparisons of the fixed stories260K run. A trial is two
// ordinary Streamprint pairs, per delta first and per frame second.
import metrics from '../../shared/metrics.js'
import {steps} from './model.js'

const policies = ['immediate','frame']
const limit = 30
const usage = 'Usage: node tools/stories/run.js [--repeat 1..30] [--check]'

export function runOptions(args) {
  let count, check = false
  for (let i=0; i<args.length; i++) {
    if (args[i]==='--check' && !check) check = true
    else if (args[i]==='--repeat' && count===undefined) {
      const value = args[++i]
      if (!/^[1-9]\d?$/.test(value) || Number(value)>limit) throw Error(usage)
      count = Number(value)
    } else throw Error(usage)
  }
  return {count:count ?? 1, check}
}

function countTrials(n) {
  if (!Number.isInteger(n) || n<1 || n>limit)
    throw Error('Expected 1–30 complete trials, two recordings per trial.')
}

export function parseTrials(bytes) {
  let lines
  try {
    lines = new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/\r?\n$/,'').split(/\r?\n/)
  } catch {
    throw Error('Invalid UTF-8.')
  }
  countTrials(lines.length/2)
  // Avoid exposing source text, paths or other metadata in errors.
  try {
    return Array.from({length:lines.length/2},(_,i)=>({
      immediate:JSON.parse(lines[2*i]),frame:JSON.parse(lines[2*i+1])
    }))
  } catch {
    throw Error('Invalid trial JSON.')
  }
}

function range(values) {
  const sorted = values.sort((a,b)=>a-b)
  const mid = Math.floor(sorted.length/2)
  const median = sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2
  return {min:sorted[0],median,max:sorted.at(-1)}
}

function measures(analysis) {
  const writes = analysis.traces[1]
  return {writes:writes.events.length,firstWriteMs:writes.first,lastWriteMs:writes.end,
    p95Ms:analysis.p95,maxWaitMs:analysis.max,peakCodePoints:analysis.peak}
}

export function summarizeTrials(trials) {
  countTrials(trials.length)
  const runs = trials.map(({immediate,frame,writer},index)=>{
    const delta = metrics.analyzePair(immediate)
    const batch = metrics.analyzePair(frame)
    const [input,output] = delta.traces
    if (input.events.length!==steps || input.total!==565)
      throw Error('Expected the complete 256-piece stories260K run.')
    // The fixed model emits exactly one nonempty piece per SSE write.
    // Compare lengths only. The two clocks have independent origins.
    if (writer !== undefined) {
      const writes = metrics.summarize(writer)
      if (writes.events.length!==steps || writes.events.some(([,n],i)=>input.events[i][1]!==n))
        throw Error('Server writes and app receipts must match piece by piece.')
    }
    if (frame.received.length!==steps || input.events.some(([time,n],i)=>
      frame.received[i][0]!==time || frame.received[i][1]!==n))
      throw Error('Policies must share one receipt timeline.')
    if (input.events.some(([,n],i)=>n!==trials[0].immediate.received[i][1]))
      throw Error('The sequence of piece sizes changed between trials.')
    const nextArrival = i => input.events[i]?.[0] ?? Infinity
    if (output.events.length!==steps || input.events.some(([,n],i)=>
      output.events[i][1]!==n || output.events[i][0]>nextArrival(i+1)))
      throw Error('Expected one immediate write per delta before the next receipt.')
    // A frame flushes all pending pieces. Its last piece must have been
    // written to the first element already, while the next one is still due.
    let next=0
    for (const [time,size] of frame.committed) {
      let remaining=size
      while (remaining>0) remaining-=input.events[next++][1]
      if (remaining || time<output.events[next-1][0] || time>nextArrival(next))
        throw Error('Expected frame writes to flush whole pending deltas.')
    }
    return {trial:index+1,firstReceiptMs:input.first,lastReceiptMs:input.end,
      immediate:measures(delta),frame:measures(batch)}
  })
  // Compute the median of per-run p95s, giving every trial equal weight.
  const ranges = {}
  for (const policy of policies) {
    ranges[policy] = {}
    for (const key of Object.keys(runs[0][policy])) {
      ranges[policy][key] = range(runs.map(run=>run[policy][key]))
    }
  }
  return {runs,ranges}
}

export function printStudy({runs,ranges}) {
  console.table(runs.flatMap(({trial,firstReceiptMs,lastReceiptMs,...stats}) =>
    policies.map(policy=>({trial,policy,firstReceiptMs,lastReceiptMs,...stats[policy]}))))
  if (runs.length===1) return
  console.log('Across all trials, including the first. Each p95 is computed within a single trial.')
  console.table(policies.flatMap(policy=>Object.entries(ranges[policy])
    .map(([metric,spread])=>({policy,metric,...spread}))))
}
