// Four controlled 48-code-point recordings. The Node and browser clocks
// have different origins. Only intervals within one track are comparable.
import metrics from '../shared/metrics.js'

export const stageNames = ['steady','server','reader','ui']
const names = ['Steady','Server hold','Reader hold','UI hold']
const colors = ['#006459','#234ad8','#b83f13']

function checkTrack(track,batched) {
  if (track.total !== 48 || track.events.length !== (batched ? 24 : 48) ||
      track.events.some(([,n],i) => n !== (batched && i === 12 ? 25 : 1)))
    throw Error('Expected the 48-delta stage experiment')
}

// The first 12 and last 11 code points each have their own event. Keep
// separate writes distinct even if whole-millisecond timestamps coincide.
function releaseBurst(track) {
  const times = track.events.slice(12,-11).map(([ms])=>ms)
  return {count:times.length,spanMs:times.at(-1)-times[0],timestamps:new Set(times).size}
}

export function compareStages(rows,{separateWrites=false}={}) {
  if (rows.length !== stageNames.length || rows.some(({mode},i) => mode !== stageNames[i]))
    throw Error('Expected steady, server, reader and UI recordings in order')
  const tracks = []
  const summary = rows.map(({mode,writer,pair}) => {
    const writes = metrics.summarize(writer)
    const {traces:[receipt,commit],p95} = metrics.analyzePair(pair)
    checkTrack(writes,mode === 'server' && !separateWrites)
    checkTrack(receipt,false)
    checkTrack(commit,mode === 'ui')
    tracks.push([writes,receipt,commit])
    return {mode,writeGapMs:writes.gap,receiptGapMs:receipt.gap,commitGapMs:commit.gap,uiP95Ms:p95}
  })

  // A delayed stage should show a large gap there and downstream. Only the
  // UI hold should produce a substantial wait *after* app receipt.
  const held = [], regular = []
  function expectHold(value,delayed) {
    if (delayed) held.push(value)
    else regular.push(value)
  }
  for (const r of summary) {
    expectHold(r.writeGapMs,r.mode === 'server')
    expectHold(r.receiptGapMs,r.mode === 'server' || r.mode === 'reader')
    expectHold(r.commitGapMs,r.mode !== 'steady')
    expectHold(r.uiP95Ms,r.mode === 'ui')
  }
  // Allow scheduling noise around the shortest intended hold (24 × 32 ms).
  const shortest = Math.min(...held)
  if (shortest < 24*32*0.75 || shortest <= 2*Math.max(...regular))
    throw Error('The stage holds were indistinct. Rerun on a less busy host.')
  const [server,app] = tracks[1]
  const burst = {writes:releaseBurst(server),receipts:releaseBurst(app)}
  if (server.timeAtOffset(12)-server.timeAtOffset(11) !== server.gap ||
      burst.writes.spanMs*2 >= server.gap)
    throw Error('Expected a server pause after position 12 followed by a burst.')
  return {summary,svg:draw(tracks,summary),burst}
}

function draw(rows,summary) {
  const span = Math.max(...rows.flat().map(t=>t.end-t.first))
  const scale = Math.ceil(span/100)*100
  const x = ms => +(ms*264/scale).toFixed(2)
  const label = (left,top,value,size=16,color='#565751',align='start') =>
    `<text x="${left}" y="${top}" font-family="monospace" font-size="${size}" fill="${color}" text-anchor="${align}">${value}</text>`

  function chart(track,j) {
    const ink = colors[j]
    const byTime = new Map()
    for (const [time,n] of track.events) byTime.set(time,(byTime.get(time)||0)+n)
    const marks = Array.from(byTime,([time,n])=>{
      const half = Math.round(5+4*Math.sqrt(n))
      return `M${x(time-track.first)} ${80-half}v${half*2}`
    }).join('')
    const start = x(track.from-track.first)
    const width = x(track.gap)
    return `<g transform="translate(${282+j*310} 0)" fill="${ink}">
      <text y="42" font-size="34" font-weight="bold">${track.gap}<tspan font-size="18"> ms</tspan></text>
      <rect x="${start}" y="55" width="${width}" height="50" opacity=".13"/>
      <path d="M0 80H264" stroke="${ink}" stroke-opacity=".35"/>
      <path d="${marks}" stroke="${ink}" stroke-width="2.4"/>
    </g>`
  }

  function row(tracks,i) {
    return `<g transform="translate(0 ${206+i*123})">
      <path d="M40 0H1200" stroke="#bcbdb3"/>
      <text x="40" y="48" font-size="25" font-weight="bold">${names[i]}</text>
      ${label(40,85,'UI p95  '+summary[i].uiP95Ms+' ms')}
      ${tracks.map(chart).join('\n')}
    </g>`
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="818" viewBox="0 0 1240 818" font-family="Arial,sans-serif" fill="#20211e">
  <title>Where does the longest pause first appear?</title>
  <desc>Longest gaps in milliseconds for server writes, app receipts and DOM writes, respectively. ${summary.map(({writeGapMs,receiptGapMs,commitGapMs},i)=>names[i]+' '+[writeGapMs,receiptGapMs,commitGapMs].join(', ')+'.').join(' ')} Each strip starts at its own first event.</desc>
  <rect width="1240" height="818" fill="#f6f5ef"/>
  ${label(40,45,'STREAMPRINT   /   STAGE STUDY',17,colors[0])}
  ${label(1200,45,'NODE  →  CHROMIUM     /     LOCAL SSE',17,'#565751','end')}
  <text x="38" y="116" font-size="54" font-weight="bold" letter-spacing="-2.3">Where does the pause first appear?</text>
  ${label(40,182,'CONDITION',17)}
  ${['01  SERVER WRITE','02  APP RECEIPT','03  DOM WRITE'].map((v,j)=>label(282+j*310,182,v,18,colors[j])).join('')}
  ${rows.map(row).join('\n')}
  <path d="M40 698H1200" stroke="#20211e"/>
  <text x="40" y="738" font-size="20">Shading marks the longest gap. Taller strokes show more text at the same millisecond.</text>
  ${label(40,782,'EACH STRIP STARTS AT ITS FIRST EVENT   /   0–'+scale+' ms   /   48 CODE POINTS PER RUN')}
</svg>\n`
}
