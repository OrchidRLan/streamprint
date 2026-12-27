import metrics from '../../shared/metrics.js'
import {summarizeTrials} from './trials.js'

// Every row has the same horizontal and vertical scales. Keep every queue
// step, including rises that lasted only one millisecond.
export function renderStudy(trials) {
  const {runs,ranges} = summarizeTrials(trials)
  const blue = '#234ad8', orange = '#b83f13', teal = '#006559', gray = '#545550'
  const bottom = 188 + runs.length*54, height = bottom+99
  const duration = Math.max(4,4*Math.ceil(ranges.frame.lastWriteMs.max/4))
  const maximum = Math.max(1,ranges.frame.peakCodePoints.max)
  const x = ms => +(98+570*ms/duration).toFixed(2)
  const y = amount => +(-36*amount/maximum).toFixed(2)
  function text(x,y,value,fill=gray,anchor='start',size=15) {
    return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}">${value}</text>`
  }
  const triangle = (x,y)=>`<path d="M${x} ${y}l-6 -9h12Z" fill="${blue}"/>`
  const dot = (x,y)=>`<circle cx="${x}" cy="${y}" r="4.5" fill="${orange}" stroke="#f6f5ef"/>`
  const grid = Array.from({length:5},(_,i)=>{
    const t = i*duration/4
    return `<path d="M${x(t)} 188V${bottom}" stroke="#d7d9cf"/>
      ${text(x(t),178,t+' ms',gray,'middle',duration>99999 ? 12 : 15)}`
  }).join('\n')
  const rows = runs.map(({trial,frame,lastReceiptMs},i)=>{
    const pair = trials[i].frame
    const {steps} = metrics.analyzePair(pair)
    const queue = steps.map(([ms,n])=>'H'+x(ms)+'V'+y(n)).join('')
    return `<g transform="translate(0 ${232+i*54})">
      <title>Trial ${trial}. Final receipt at ${lastReceiptMs} ms. Peak ${frame.peakCodePoints} code points, ${frame.writes} writes, p95 wait ${frame.p95Ms} ms.</title>
      <path d="M98 0H668" stroke="#bdbfb5"/>
      <path d="M98 0${queue}Z" fill="${teal}"/>
      <path d="M${x(lastReceiptMs)} -36V0" stroke="${blue}" stroke-width="1.6" stroke-dasharray="3 3"/>
      ${pair.committed.map(([t])=>dot(x(t),0)).join('')}
      ${triangle(x(lastReceiptMs),-36)}
      ${text(40,-11,String(trial).padStart(2,'0'))}
      ${text(738,-10,frame.peakCodePoints,teal,'middle',20)}
      ${text(832,-10,frame.writes,orange,'middle',20)}
      ${text(933,-10,frame.p95Ms,'#20211e','middle',frame.p95Ms>99999 ? 15 : 20)}
    </g>`
  }).join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="${height}" viewBox="0 0 1024 ${height}" font-family="monospace" fill="#20211e">
  <title>Waiting for the next frame</title>
  <desc>Each row shows the number of code points pending a DOM write over time. The height scale goes from zero to ${maximum}. Across ${runs.length} runs, the median per-frame p95 wait was ${ranges.frame.p95Ms.median} ms. Per-delta writes had a median p95 wait of ${ranges.immediate.p95Ms.median} ms.</desc>
  <rect width="1024" height="${height}" fill="#f6f5ef"/>
  ${text(40,37,'STREAMPRINT  /  03     CPU STUDY',teal)}
  ${text(984,37,'stories260K  →  SSE  →  CHROMIUM',gray,'end')}
  <text x="38" y="94" font-family="Arial,sans-serif" font-size="52" font-weight="bold" letter-spacing="-2">Waiting for the next frame</text>
  <rect x="40" y="120" width="16" height="14" fill="${teal}"/>
  ${text(67,133,'Code points waiting (0–'+maximum+')',teal)}
  ${triangle(416,132)}${text(432,133,'Last receipt',blue)}
  ${dot(638,128)}${text(653,133,'DOM write on animation frame',orange)}
  ${text(40,178,'RUN')}${grid}
  ${text(738,178,'PEAK',teal,'middle')}${text(832,178,'WRITES',orange,'middle')}${text(933,178,'P95 (ms)',gray,'middle')}
  ${rows}
  <path d="M40 ${bottom+12}H984" stroke="#20211e"/>
  ${text(40,bottom+46,'Each run delivered the same 256 pieces. The queue resets when the browser appends a batch.')}
  ${text(40,bottom+73,'P95 measures the wait from app receipt to DOM write across 565 code points in each run.')}
</svg>\n`
}
