// Horizontal position encodes text position, never either machine's clock.
// Both panels use the same pixels per millisecond, with zero on the rule.
function alignmentPrint({codePoints,minShift,maxShift,maxWait,selected:s},bins) {
  const height = maxWait ? 800 : 600
  const white = '#f6f3e9', muted = '#b8c7d5', blue = '#77b6ff', green = '#a6ebcd'
  const orange = '#ff9669', lime = '#deff63'
  const num = n => n.toLocaleString('en-US')
  const ms = n => num(n)+' ms'
  const signed = n => (n > 0 ? '+' : '')+ms(n)
  const round = n => +n.toFixed(2)
  const label = (x,y,text,size=16,fill=white,anchor='start') =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}">${text}</text>`
  // Give millisecond rounding noise some headroom on otherwise flat runs.
  const extent = Math.max(10,-minShift.ms,maxShift.ms,maxWait?.ms||0)
  const unit = 10**Math.floor(Math.log10(extent))
  const scale = Math.ceil(extent/unit)*unit
  const step = 900/bins.length
  const at = index => round(250+(index+.5)*step)
  const cursor = at(Math.floor((s.point-1)*bins.length/codePoints))
  const rise = n => round(114*n/scale)

  function marks(key,y,color,sign) {
    const d = bins.map((bin,i)=>{
      const n = bin[key]
      return n*sign > 0 ? `M${at(i)} ${y}v${-rise(n)}` : ''
    }).join('')
    return d ? `<path d="${d}" stroke="${color}" stroke-width="${round(Math.min(30,step*.76))}"/>` : ''
  }
  const dot = y => `<circle cx="${cursor}" cy="${y}" r="6.5" fill="${lime}" stroke="#101827" stroke-width="2"/>`
  const rule = y => `<path d="M250 ${y}H1150" stroke="#718198"/>`
  const guide = (y,value,ink) => label(228,y+5,value,15,ink,'end')+
    `<path d="M250 ${y}H1150" stroke="#425165" stroke-dasharray="3 6"/>`
  const reading = (x,title,value,color) => label(x,151,title,15,muted)+label(x,190,value,27,color)
  const left = (y,title,first,second) => label(44,y,title,18)+label(44,y+30,first,15,muted)+label(44,y+52,second,15,muted)
  const title = 'Code point '+num(s.point)+' of '+num(codePoints)
  const note = bins.length === codePoints ? 'One column per code point' : bins.length+' groups · peak in each direction'
  const desc = `Server elapsed ${ms(s.serverElapsedMs)}. App elapsed ${ms(s.receiptElapsedMs)}. Receipt shift ${signed(s.shiftMs)}.`+
    (maxWait ? ` UI wait ${ms(s.uiWaitMs)}.` : '')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}" viewBox="0 0 1200 ${height}" font-family="monospace">
  <title>Streamprint / ${title}</title>
  <desc>${desc} Each clock starts at its first text. Receipt shift ranges from ${signed(minShift.ms)} to ${signed(maxShift.ms)}.</desc>
  <rect width="1200" height="${height}" fill="#101827"/>
  ${label(44,40,'STREAMPRINT    /    TEXT ALIGNMENT',16,lime)}
  ${label(1150,40,'SERVER   →   APP'+(maxWait?'   →   DOM':''),16,muted,'end')}
  <text x="42" y="101" fill="${white}" font-family="Arial,sans-serif" font-size="46" font-weight="bold" letter-spacing="-1.8">${title}</text>
  ${reading(44,'SERVER ELAPSED',ms(s.serverElapsedMs),white)}
  ${reading(320,'APP ELAPSED',ms(s.receiptElapsedMs),white)}
  ${reading(598,'RECEIPT SHIFT',signed(s.shiftMs),s.shiftMs<0?green:blue)}
  ${maxWait ? reading(878,'UI WAIT',ms(s.uiWaitMs),orange) : ''}
  <path d="M44 218H1150M44 ${height-94}H1150" stroke="#45546a"/>
  ${left(330,'Receipt shift','Longer above','Shorter below')}
  ${guide(254,'+'+ms(scale),blue)}
  ${guide(482,ms(-scale),green)}
  ${label(1150,243,'App elapsed − server elapsed',15,muted,'end')}
  ${label(228,373,'0',15,muted,'end')}
  ${rule(368)}
  ${marks('high',368,blue,1)}
  ${marks('low',368,green,-1)}
  ${maxWait ? left(574,'UI wait','From receipt','to DOM write')+guide(551,ms(scale),orange)+label(228,670,'0',15,muted,'end')+rule(665)+marks('wait',665,orange,1) : ''}
  <path d="M${cursor} 254V${maxWait?665:482}" stroke="${lime}" stroke-width="1.6" stroke-dasharray="4 4"/>
  ${dot(368-rise(s.shiftMs))}
  ${maxWait ? dot(665-rise(s.uiWaitMs)) : ''}
  ${label(44,height-58,note,16,muted)}
  ${label(1150,height-58,'First code point   →   Last code point',16,muted,'end')}
  ${label(44,height-26,'Each elapsed time starts with the first text. Shift excludes startup and cannot measure one-way latency.',16,white)}
</svg>\n`.replace(/^ +\n/gm,'')
}

if (typeof module !== 'undefined') module.exports = {alignmentPrint}
