// Each queue step covers [start, end). The end belongs to the next
// step, so a flush on a sector boundary leaves the following sector clear.
function dialPeaks(pair) {
  const peaks = new Float64Array(288)
  const end = pair.traces[1].end
  for (let i=0; i+1<pair.steps.length; i++) {
    const [start,n] = pair.steps[i]
    if (!n) continue
    const first = Math.floor(start*peaks.length/end)
    const limit = Math.ceil(pair.steps[i+1][0]*peaks.length/end)
    for (let j=first; j<limit; j++) peaks[j] = Math.max(peaks[j],n)
  }
  return peaks
}

// Reveal marks once, leaving the ordinary finished print behind. The SVG
// has no script, and a viewer without motion support sees the final state.
const replayStyle = `
    <style>
      @media screen and (prefers-reduced-motion:no-preference) {
        @keyframes sp-arrive {from{opacity:0}to{opacity:1}}
        @keyframes sp-trace {from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
        @keyframes sp-clock {from{transform:rotate(0deg);opacity:1}to{transform:rotate(324deg);opacity:1}}
        .sp-mark {animation:sp-arrive 1ms step-start var(--sp-at) backwards}
        .sp-draw {stroke-dasharray:1;animation:sp-trace var(--sp-wait) linear var(--sp-at) backwards}
        .sp-hand {animation:sp-clock 4000ms linear}
      }
    </style>`

// Render an analyzed receipt-commit pair as a portable timing print.
function renderDial(pair, light = false, replay = false) {
  const [receipt,commit] = pair.traces
  const motion = replay && commit.end > 0
  const {ink,muted,paper,startInk,endInk,tint1,tint2,rule,grid,rim} = light ? {
    ink:'#18202c', muted:'#455064', paper:'#fbf8ef', rule:'#88929d', grid:'#cbd2d5',
    startInk:'#2445b8', endInk:'#bc3d18', tint1:'#ae4768', tint2:'#226b85', rim:'#057669'
  } : {
    ink:'#f6f2e8', muted:'#a4b3c0', paper:'#101827', rule:'#556271', grid:'#344458',
    startInk:'#deff63', endInk:'#ff7048', tint1:'#f6bd8f', tint2:'#6bdccd', rim:'#70dfcc'
  }
  const sans = 'Arial,Helvetica,sans-serif'
  const mono = 'ui-monospace,Consolas,monospace'
  const number = n => n.toLocaleString('en-US')
  const round = n => +n.toFixed(2)
  const start = -Math.PI * 0.4, span = Math.PI * 1.8
  const angle = time => start + span * (time / (commit.end || 1))
  const outer = 348, inner = 125
  const point = (r,a) => `${round(r*Math.cos(a))} ${round(r*Math.sin(a))}`
  const ring = r => `M${point(r,start)}A${r} ${r} 0 1 1 ${point(r,start+span)}`
  const segment = (a,r1,r2) => `M${point(r1,a)}L${point(r2,a)}`
  const total = receipt.total
  const subset = pair.flow.length === total ? '' : `${pair.flow.length} OF `
  const coverage = `${subset}${number(total)} CODE POINT${total === 1 ? '' : 'S'}`
  const at = t => +(4000*t/commit.end).toFixed(6)
  const mark = t => motion ? ` class="sp-mark" style="--sp-at:${at(t)}ms"` : ''
  function timedPath(d,from,to) {
    if (!motion) return d
    const timing = to > from
      ? ` pathLength="1" class="sp-draw" style="--sp-at:${at(from)}ms;--sp-wait:${at(to-from)}ms"`
      : mark(from)
    return `<path d="${d}"${timing}/>`
  }
  function strokes(paths,stroke,width) {
    const paint = `stroke="${stroke}" stroke-width="${width}"`
    const body = paths.join('')
    return motion ? `<g ${paint}>${body}</g>` : `<path d="${body}" ${paint}/>`
  }

  // Angle encodes time at both ends. A smoothstep interpolation follows
  // the clockwise delay, including waits longer than half a revolution.
  // Fit cubic pieces with matching tangents instead of taking a shortcut
  // across the center. A zero wait is a radial line.
  function thread(from,to) {
    const a = angle(from), delta = angle(to)-a
    if (!delta) return segment(a,outer,inner)
    const count = Math.ceil(delta*3)+2
    function sample(u) {
      const theta = a + delta*u*u*(3-2*u)
      const r = outer + (inner-outer)*u
      const dr = inner-outer, turn = delta*6*u*(1-u)
      const c = Math.cos(theta), s = Math.sin(theta)
      const x = r*c, y = r*s
      const dx = (dr*c - y*turn)/(3*count), dy = (dr*s + x*turn)/(3*count)
      return k => `${round(x+dx*k)} ${round(y+dy*k)}`
    }
    let p = sample(0)
    let path = `M${p(0)}`
    for (let i=1; i<=count; i++) {
      const q = sample(i/count)
      path += `C${p(1)} ${q(-1)} ${q(0)}`
      p = q
    }
    return path
  }

  const ticks = []
  for (let i=0; i<=144; i++) {
    const a = start+span*i/144
    ticks.push(segment(a,429,i%12===0 ? 449 : i%3===0 ? 439 : 433))
  }
  // Bin the exact backlog steps into a fixed number of time sectors. Keep
  // the peak in each sector, even for a one-millisecond burst.
  const bars = []
  const peaks = dialPeaks(pair)
  peaks.forEach((peak,i) => {
    if (!peak) return
    const d = segment(start+span*(i+0.5)/peaks.length,367,368+47*peak/pair.peak)
    // Reveal a sector's peak only when that entire interval has elapsed.
    bars.push(timedPath(d,commit.end*(i+1)/peaks.length))
  })
  const threads = []
  const dots = [new Map(),new Map()]
  for (const [a,b] of pair.flow) {
    threads.push(timedPath(thread(a,b),a,b))
    dots[0].set(a,(dots[0].get(a)||0)+1)
    dots[1].set(b,(dots[1].get(b)||0)+1)
  }
  function marks(index,r,fill) {
    return Array.from(dots[index],([t,n]) => {
      const a = angle(t)
      return `<circle cx="${round(r*Math.cos(a))}" cy="${round(r*Math.sin(a))}" r="${round(Math.min(12,3+1.6*Math.sqrt(n)))}" fill="${fill}"${mark(t)}/>`
    }).join('')
  }
  function stat(x,label,n,unit) {
    const value = n === null ? 'n/a' : number(n)
    const size = Math.min(56,Math.floor(420/(value.length+unit.length*.62)))
    return `<g transform="translate(${x} 0)">
      <text y="1178" font-size="19" fill="${muted}" letter-spacing="1">${label}</text>
      <text y="1245" font-family="${sans}" font-weight="bold" font-size="${size}">${value}<tspan font-size="${Math.min(24,size)}">${n === null ? '' : ' '+unit}</tspan></text>
    </g>`
  }
  const p95 = number(pair.p95)
  const range = commit.end ? `0 – ${number(commit.end)} ms` : '0 ms'
  const size = Math.min(74,Math.floor(300/p95.length))
  const gap = t => t.gap === null ? 'unavailable' : `${number(t.gap)} ms`
  const sweep = motion ? `
      <g class="sp-hand" opacity="0">
        <path d="${segment(start,107,447)}" stroke="${ink}" opacity=".56" stroke-width="2"/>
        <path d="${segment(start,426,457)}" stroke="${startInk}" stroke-width="7" stroke-linecap="round"/>
      </g>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350" role="img" aria-labelledby="title desc" font-family="${mono}" fill="${ink}">
  <title id="title">Streamprint / Arrival to commit</title>
  <desc id="desc">Time runs clockwise from 0 to ${number(commit.end)} ms. Each line connects a code point's arrival on the outer ring to its DOM update on the inner ring. ${coverage}. The 95th percentile wait is ${p95} ms. Longest receipt gap ${gap(receipt)}, longest DOM gap ${gap(commit)}. Peak backlog ${number(pair.peak)} code points.${motion?' The four-second replay follows the recorded timing once.':''}</desc>
  <defs>${motion?replayStyle:''}
    <radialGradient id="thread" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${outer}">
      <stop offset=".36" stop-color="${endInk}"/><stop offset=".55" stop-color="${tint1}"/>
      <stop offset=".78" stop-color="${tint2}"/><stop offset="1" stop-color="${startInk}"/>
    </radialGradient>
  </defs>
  <rect width="1080" height="1350" fill="${paper}"/>
  <path d="M54 81H1026M54 1131H1026M54 1280H1026" stroke="${rule}" fill="none"/>
  <g transform="translate(55 36)" fill="${startInk}">
    <path d="M0 6h5v12H0zM9 0h5v24H9zM18 4h5v16H18zM27 1h5v22H27z"/>
  </g>
  <text x="102" y="56" font-size="23" letter-spacing="3">STREAMPRINT</text>
  <text x="1026" y="56" font-size="21" fill="${muted}" text-anchor="end">${coverage}</text>
  <g font-family="${sans}" font-size="113" font-weight="bold" letter-spacing="-6">
    <text x="49" y="191" fill="${startInk}">Arrival</text>
    <path d="M431 154H573M539 120L573 154L539 188" stroke="${ink}" stroke-width="7" fill="none"/>
    <text x="1025" y="191" fill="${endInk}" text-anchor="end">Commit</text>
  </g>
  <g transform="translate(540 657)">
    <g fill="none" stroke="${grid}">
      <path d="${[125,181,237,293,348,367,429].map(ring).join('')}"/>
      <path d="${ticks.join('')}" stroke="${muted}" stroke-width="1.4"/>
      ${strokes(bars,rim,3.6)}
      ${strokes(threads,'url(#thread)',pair.flow.length > 90 ? 1.8 : 2.7)}${sweep}
    </g>
    ${marks(0,outer,startInk)}
    ${marks(1,inner,endInk)}
    <g text-anchor="middle">
      <text y="-394" font-size="19" fill="${muted}" letter-spacing="2">CLOCKWISE</text>
      <text y="-358" font-size="${Math.min(25,Math.floor(325/range.length))}">${range}</text>
      <path d="M-54 -335Q0 -345 54 -335M43 -345L54 -335L40 -330" stroke="${ink}" stroke-width="2" fill="none"/>
      <text y="-48" font-size="18" letter-spacing="2">P95 WAIT</text>
      <text y="25" font-family="${sans}" font-size="${size}" font-weight="bold">${p95}</text>
      <text y="67" font-size="22" fill="${muted}">ms</text>
    </g>
  </g>
  ${stat(54,'MAX RECEIPT GAP',receipt.gap,'ms')}
  ${stat(388,'MAX DOM GAP',commit.gap,'ms')}
  ${stat(722,'PEAK BACKLOG',pair.peak,'code pts')}
  <text x="54" y="1321" font-size="19" fill="${muted}">OUTER BARS / QUEUE DEPTH</text>
  <text x="1026" y="1321" text-anchor="end" font-size="19" fill="${muted}">INNER DOTS / DOM WRITES</text>
</svg>\n`
}

if (typeof module !== 'undefined') module.exports = {renderDial,dialPeaks}
