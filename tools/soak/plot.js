// One mark per request at its pair's completion time. No interpolation.
// The plots use independent scales to make small timing changes visible.
export function plotSamples(rows,stats) {
  const {runs,spanMs,breaks,trialLimit} = stats
  const height = trialLimit ? 834 : 790
  const limitMs = trialLimit?.limitMs
  const start = 322, end = 1100
  const x = time => spanMs ? start+(end-start)*time/spanMs : start
  const n = value => value.toLocaleString('en-US')
  const two = value => String(value).padStart(2,'0')
  const elapsed = value => {
    if (value<1000) return value+' ms'
    if (value<60000) return (value/1000).toFixed(1)+' s'
    if (value>=86400000) return (value/86400000).toFixed(2)+' d'
    const seconds = Math.floor(value/1000)
    const hours = Math.floor(seconds/3600)
    return (hours ? hours+'h ' : '')+two(Math.floor(seconds/60)%60)+'m '+two(seconds%60)+'s'
  }
  const ink = '#f7f6ee', quiet = '#b3bdcb', guide = '#3c4759', accent = '#dbff72', line = '#ffcc72'
  const label = (x,y,text,size=17,fill=quiet,anchor='start',style='') =>
    '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" font-size="'+size+'" fill="'+fill+'" '+style+'>'+text+'</text>'
  const heading = 'font-family="Arial,sans-serif" font-weight="bold" letter-spacing="-1"'
  function track(column,top,title,color,stats) {
    const bottom = top+150
    const low = Math.max(0,stats.min-1), high = stats.max+1
    const y = gap => top+(high-gap)*150/(high-low)
    const marks = rows.map(row=>'M'+x(row[0]).toFixed(2)+' '+y(row[column][2]).toFixed(2)+'h.01').join('')
    const bands = (breaks||[]).map(({afterRun},i)=>{
      const a = x(rows[afterRun-1][0]), b = x(rows[afterRun][0])
      const pattern = i%2 ? 'reverse' : 'hatch'
      return '<rect x="'+a.toFixed(2)+'" y="'+top+'" width="'+(b-a).toFixed(2)+'" height="150" fill="url(#'+pattern+')"/>'
    }).join('')
    return [
      label(52,top+7,title,23,color,'start',heading),
      label(52,top+62,n(stats.p50),stats.p50>=100000 ? 28 : 46,ink,'start',heading),
      label(52,top+86,'p50 · ms',16),
      label(52,top+122,'p95  '+n(stats.p95),17,quiet),
      label(52,top+148,'max  '+n(stats.max),17,quiet),
      '<rect x="'+start+'" y="'+top+'" width="'+(end-start)+'" height="150" fill="#182337"/>',
      bands,
      '<path d="M'+start+' '+top+'H'+end+' M'+start+' '+(top+75)+'H'+end+' M'+start+' '+bottom+'H'+end+'" stroke="'+guide+'" stroke-dasharray="3 5"/>',
      label(start-14,top+6,n(high),16,quiet,'end'),
      label(start-14,bottom+5,n(low),16,quiet,'end'),
      limitMs>=low && limitMs<=high
        ? '<path d="M'+start+' '+y(limitMs).toFixed(2)+'H'+end+'" stroke="'+line+'" stroke-dasharray="9 5"/>' : '',
      '<path d="'+marks+'" fill="none" stroke="'+color+'" stroke-linecap="round" stroke-width="4" opacity=".92"/>'
    ].join('\n')
  }
  const interruptions = breaks===null ? 'Need 4 pairs to flag long intervals'
    : n(breaks.length)+(breaks.length===1 ? ' long interval' : ' long intervals')+' between checks'
  const details = breaks?.length && breaks.length<=2
    ? '   ·   '+breaks.map(gap=>'after #'+gap.afterRun+' ('+elapsed(gap.intervalMs)+')').join('   /   ') : ''
  const ticks = spanMs<4 ? [] : [1,2,3].map(i=>
    label(start+(end-start)*i/4,655,elapsed(Math.round(i*spanMs/4)),16,quiet,'middle'))
  const trial = trialLimit ? 'Over '+n(limitMs)+' ms   ·   Steady '+n(trialLimit.steadyOver)+' / '+n(runs)+
    '   ·   Held '+n(trialLimit.bufferedOver)+' / '+n(runs) : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="${height}" viewBox="0 0 1152 ${height}" font-family="ui-monospace,monospace" role="img" aria-labelledby="title description">
<title id="title">Longest receipt gaps in ${n(runs)} local HTTP pairs</title>
<desc id="description">Each dot is one request's longest gap in milliseconds. Steady SSE ranges from ${stats.steadyGapMs.min} to ${stats.steadyGapMs.max}. Deliberately buffered NDJSON ranges from ${stats.bufferedGapMs.min} to ${stats.bufferedGapMs.max}. ${interruptions}. The two scales differ. ${trial}</desc>
<defs>
<pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 8L8 0" stroke="${accent}" opacity=".55" stroke-width="1.5"/></pattern>
<pattern id="reverse" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 0L8 8" stroke="${accent}" opacity=".55" stroke-width="1.5"/></pattern>
</defs>
<rect width="1152" height="${height}" fill="#101827"/>
${label(52,54,'STREAMPRINT   /   LOOPBACK STUDY',17,accent)}
${label(end,54,'120 CHUNKS EACH',17,quiet,'end')}
<path d="M52 76H1100 M52 425H1100 M52 691H1100" stroke="${guide}"/>
${label(52,143,n(runs)+(runs===1 ? ' pair' : ' pairs')+' of HTTP streams',56,ink,'start',heading)}
${label(52,183,'One dot per request · Longest gap between receipts in ms · Separate vertical scales',18)}
${track(1,235,'Steady SSE','#81d9ff',stats.steadyGapMs)}
${track(2,468,'Held NDJSON','#ff986d',stats.bufferedGapMs)}
${label(52,655,'Elapsed time',16)}
${label(start,655,'0',16)}
${ticks.join('\n')}
${spanMs ? label(end,655,elapsed(spanMs),16,quiet,'end') : ''}
${trialLimit ? '<path d="M52 728H80" stroke="'+line+'" stroke-dasharray="9 5"/>'+label(94,734,trial,18,line) : ''}
<rect x="52" y="${height-73}" width="28" height="20" fill="url(#hatch)"/>
${label(94,height-56,interruptions+details,17,accent)}
${label(52,height-25,'The second fixture holds 42 chunks. Both requests run together on localhost.',17)}
</svg>`
}
