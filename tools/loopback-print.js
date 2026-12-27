// The lab deliberately uses 48 one-code-point deltas. Bound the number of
// curves to that fixture. General traces are handled by the offline viewer.
import metrics from '../shared/metrics.js'

export function compareStreams(pairs) {
  const rows = ['steady','server','ui'].map(mode => {
    const {traces:[receipt,commit],p95} = metrics.analyzePair(pairs[mode])
    if (receipt.total !== 48 || receipt.events.length !== 48 || commit.events.length < 2)
      throw Error('Expected the 48-delta browser experiment')
    return {receipt,commit,p95}
  })
  const duration = Math.ceil(Math.max(1,...rows.map(r=>r.commit.end))/100)*100
  const x = ms => +(245 + ms*570/duration).toFixed(2)
  const blue = '#234ad8', orange = '#b83f13', teal = '#006559'
  const label = (left,top,text,color,align='start') =>
    `<text x="${left}" y="${top}" fill="${color}" text-anchor="${align}" font-family="monospace" font-size="15">${text}</text>`

  function dots(events, y, color) {
    const counts = new Map()
    for (const [time,n] of events) counts.set(time,(counts.get(time) || 0) + n)
    return Array.from(counts, ([time,n]) =>
      `<circle cx="${x(time)}" cy="${y}" r="${(1.75+1.2*Math.sqrt(n)).toFixed(2)}" fill="${color}"/>`).join('')
  }
  function row({receipt,commit,p95},i) {
    const title = ['Steady','Server hold','UI hold'][i]
    const ends = commit.events.flatMap(([time,n]) => Array(n).fill(time))
    const links = receipt.events.map(([t],j) => {
      const start = x(t), end = x(ends[j])
      return `M${start} 28 C${start} 78 ${end} 70 ${end} 120`
    }).join('')
    const values = [receipt.gap,commit.gap,p95]
    return `<g transform="translate(0 ${186+i*151})">
      <path d="M40 0H1200" stroke="#bcbdb3"/>
      <text x="40" y="82" font-size="23" font-weight="bold">${title}</text>
      ${label(225,33,'APP',blue,'end')}${label(225,125,'DOM',orange,'end')}
      <path d="M245 28H815M245 120H815" stroke="#d0d2ca"/>
      <path d="${links}" fill="none" stroke="${teal}" stroke-opacity=".75" stroke-width="1.6"/>
      ${dots(receipt.events,28,blue)}${dots(commit.events,120,orange)}
      ${values.map((v,k) => `<text x="${911+115*k}" y="87" font-family="monospace" font-size="${v>9999 ? 20 : 33}" font-weight="bold" text-anchor="middle" fill="${[blue,orange,teal][k]}">${v}</text>`).join('')}
    </g>`
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="728" viewBox="0 0 1240 728" fill="#20211e" font-family="Arial,sans-serif">
  <title>Streamprint / Three paths from HTTP to DOM</title>
  <desc>Each line follows one code point from app receipt to DOM append. Rows show steady output, server buffering and UI batching. Columns show longest arrival gap, longest append gap and the 95th percentile wait in milliseconds.</desc>
  <rect width="1240" height="728" fill="#f6f5ef"/>
  ${label(40,43,'STREAMPRINT   /   02     BROWSER EXPERIMENT',teal)}
  ${label(1200,43,'LOCAL SSE    →    CHROMIUM     /     MILLISECONDS','#545550','end')}
  <text x="38" y="111" font-size="54" font-weight="bold" letter-spacing="-2.5">Where did the pause start?</text>
  ${label(40,166,'CONDITION','#545550')}${label(245,166,'0 ms','#545550')}${label(815,166,duration+' ms','#545550','end')}
  ${label(911,166,'APP GAP',blue,'middle')}${label(1026,166,'DOM GAP',orange,'middle')}${label(1141,166,'UI p95',teal,'middle')}
  ${rows.map(row).join('\n')}
  <path d="M40 639H1200" stroke="#20211e"/>
  <text x="40" y="681" font-size="19">Each line tracks one code point from receipt to DOM update. Larger dots mark more text at the same millisecond.</text>
  ${label(40,710,'48 SYNTHETIC DELTAS PER RUN     /     GAPS SHOW THE LONGEST INTERVAL BETWEEN EVENTS','#545550')}
</svg>\n`
}
