// A row comes from demo.js --check. Only validated integers survive parsing.
// Both formats keep the two simultaneous requests together.
export function parseSamples(bytes) {
  let text
  try {
    text = new TextDecoder('utf-8',{fatal:true}).decode(bytes)
  } catch {
    throw Error('Invalid UTF-8 in check results.')
  }
  const rows = text.replace(/\r?\n$/,'').split(/\r?\n/,10001)
  if (!text || rows.length > 10000) throw Error('Expected 1–10,000 check results.')
  const absolute = !rows[0].startsWith('[')
  let origin, previous = -1
  return rows.map((row,i) => {
    let time, steady, held
    try {
      if (row.length > 512) throw Error()
      if (absolute) {
        const stamp = row.slice(0,24)
        const results = JSON.parse(row.slice(25))
        time = Date.parse(stamp)
        if (row[24]!==' ' || new Date(time).toISOString()!==stamp ||
            !Array.isArray(results) || results.length!==2) throw Error()
        ;[steady,held] = results
        origin ??= time
        time -= origin
      } else {
        const record = JSON.parse(row)
        if (!Array.isArray(record) || record.length!==3) throw Error()
        ;[time,steady,held] = record
      }
    } catch {
      throw Error('Invalid check result on line '+(i+1)+'.')
    }
    if (!Number.isSafeInteger(time) || time<=previous || (!i && time!==0))
      throw Error('Expected increasing completion times starting at offset zero on line '+(i+1)+'.')
    previous = time
    for (const item of [steady,held]) {
      if (!Array.isArray(item) || item.length!==3 || item[0]!==120 || item[1]!==603 ||
          !Number.isSafeInteger(item[2]) || item[2]<0 || item[2]>86400000)
        throw Error('Expected 120 chunks, 603 code points and a valid gap per track on line '+(i+1)+'.')
    }
    if (held[2]<850) throw Error('Buffered gap below the 850 ms fixture check on line '+(i+1)+'.')
    return [time,steady,held]
  })
}

const ascending = (a,b) => a-b
function distribution(values) {
  const sorted = values.toSorted(ascending)
  const rank = p => sorted[Math.ceil(p * sorted.length / 100)-1]
  return {min:sorted[0],p50:rank(50),p95:rank(95),p99:rank(99),max:sorted.at(-1),
    firstMaxRun:values.indexOf(sorted.at(-1))+1}
}

export function summarizeSamples(rows,limitMs) {
  const intervals = rows.slice(1).map(([time],i) => time-rows[i][0])
  const ordered = intervals.toSorted(ascending)
  const n = ordered.length
  const medianIntervalMs = n ? (ordered[(n-1)>>1] + ordered[n>>1])/2 : null
  // A single slow interval must not define the cadence by itself.
  const breaks = []
  if (n>=3) intervals.forEach((intervalMs,i) => {
    if (intervalMs>2*medianIntervalMs) breaks.push({afterRun:i+1,intervalMs})
  })
  const stats = {
    runs:rows.length, spanMs:rows.at(-1)[0], medianIntervalMs,
    breaks:n>=3 ? breaks : null,
    steadyGapMs:distribution(rows.map(row=>row[1][2])),
    bufferedGapMs:distribution(rows.map(row=>row[2][2]))
  }
  if (limitMs!==undefined) {
    // Same inclusive budget as report.js --max-gap-ms, applied to each run.
    stats.trialLimit = {limitMs,
      steadyOver:rows.filter(row=>row[1][2]>limitMs).length,
      bufferedOver:rows.filter(row=>row[2][2]>limitMs).length}
  }
  return stats
}
