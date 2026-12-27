const $ = id => document.getElementById(id)
const colors = ['#234ad8', '#c34215']
const number = new Intl.NumberFormat('en-US')
const ms = value => value === null ? 'n/a' : number.format(value) + ' ms'
let traces, names, duration, frame, width
let paired = null, revision = 0
const demoHelp = 'The HTTP demo uses the same synthetic text twice. B holds 42 chunks before releasing them. Run the UI demo to measure batching in your browser.'
const pairHelp = 'A tracks text received by the app. B tracks text appended to the DOM. Each code point contributes one delay. DOM updates can precede screen paint.'
const importHelp = 'Import a single trace into either row, or a receipt-commit JSON file into either row to replace both.'

function xAt(time, w) {
  return 10 + (w - 20) * time / duration
}

// Only regenerate geometry on import or resize. Export keeps every vector.
function chart(t, i, w, h, interactive = false) {
  const x = time => xAt(time, w)
  const center = h / 2 - 4
  const color = colors[i]
  const ticks = Math.min(duration, w < 500 && duration >= 1000000 ? 2 : 4)
  let out = ''
  for (let j = 0; j <= ticks; j++) {
    const mark = Math.round(duration * j / ticks)
    const anchor = j === 0 ? 'start' : j === ticks ? 'end' : 'middle'
    out += `<path stroke="#d4d4ca" d="M${x(mark)} 6v${h-28}"/>
      <text font-family="monospace" font-size="11" fill="#56574e" x="${x(mark)}" y="${h-4}" text-anchor="${anchor}">${mark}</text>`
  }
  if (t.gap) {
    out += `<rect x="${x(t.from)}" y="5" width="${x(t.from+t.gap)-x(t.from)}" height="${h-27}" fill="${color}" opacity=".11"/>`
  }
  let d = ''
  const events = interactive ? plotEvents(t.events, w - 20, duration) : t.events
  for (const [time, n] of events) {
    const half = Math.min(center - 8, Math.sqrt(n) * 18)
    d += `M${x(time).toFixed(2)} ${(center-half).toFixed(2)}v${(2*half).toFixed(2)}`
  }
  const strokes = `d="${d}" stroke="${color}" stroke-width="${w<600 ? 1.6 : 3}"`
  if (interactive) {
    out += `<defs>
      <path id="strokes${i}" ${strokes}/>
      <clipPath id="reveal${i}"><rect id="clip${i}" height="${h}" width="${w}"/></clipPath>
    </defs>
    <use href="#strokes${i}" opacity=".13"/>
    <use href="#strokes${i}" clip-path="url(#reveal${i})"/>
    <path id="cursor${i}" d="M0 0V${h-21}" stroke="#20211e" stroke-width=".8"/>`
  } else {
    out += `<path ${strokes}/>`
  }
  return out + `<path d="M10 ${center}H${w-10}" stroke="#20211e" stroke-width=".8"/>`
}

function show(position) {
  $('time').value = position
  $('clock').textContent = ms(position)
  if (paired) $('queue').textContent =
    number.format(paired.backlogAt(position))+' code points waiting · Peak '+number.format(paired.peak)+' at '+ms(paired.at)
  const x = xAt(position, width)
  traces.forEach((t, i) => {
    const count = arrivalsAt(t.events, position)
    $('clip'+i).setAttribute('width', count === t.events.length ? width : x)
    $('cursor'+i).setAttribute('transform', 'translate('+x+' 0)')
    $('count'+i).textContent = number.format(count)
  })
}

function draw() {
  if ($('rows').hidden) return
  width = $('rows').clientWidth
  const height = $('plot0').clientHeight
  traces.forEach((t, i) => {
    $('plot'+i).innerHTML = chart(t, i, width, height, true)
  })
  show(+$('time').value)
}

function stop() {
  cancelAnimationFrame(frame)
  frame = null
  $('play').textContent = '▶ Replay'
}

function seek(position) {
  stop()
  show(position)
  if (position < duration) $('play').textContent = '▶ Resume'
}

function loadPair(data, demo = false) {
  paired = analyzePair(data)
  traces = paired.traces
  names = ['App receipt', 'DOM commit']
  $('help').textContent = (demo ? 'This run used synthetic text, flushed every 12 code points. ' : '') + pairHelp
  render()
}

function render() {
  stop()
  duration = Math.max(1, ...traces.map(t => t.end))
  $('time').max = duration
  $('time').value = duration
  const [a, b] = traces
  $('paired').hidden = !paired
  $('peak').hidden = !paired?.peak
  $('error').textContent = ''
  $('summary').textContent = paired
    ? `At least 95% of code points reached the DOM within ${ms(paired.p95)} of receipt. Longest wait: ${ms(paired.max)}.`
    : a.gap === null || b.gap === null
      ? 'At least two chunks per trace are needed to compare pauses.'
      : `Last chunks arrived ${ms(Math.abs(a.end-b.end))} apart. Longest pause: ${ms(a.gap)} in A, ${ms(b.gap)} in B.`
  $('rows').replaceChildren()
  traces.forEach((t, i) => {
    const id = 'AB'[i]
    const row = document.createElement('section')
    row.className = 'row'
    row.style.setProperty('--ink', colors[i])
    row.setAttribute('aria-labelledby', 'title'+i)
    const range = t.gap ? ms(t.from) + ' → ' + ms(t.from+t.gap) : ''
    row.innerHTML = `<div class="info">
      <strong id="title${i}"></strong>
      <div class="stats"><span>First ${ms(t.first)}</span><span>Last ${ms(t.end)}</span><b>Gap ${ms(t.gap)}</b></div>
      <label class="upload">↑ Import ${id}<input type="file" accept=".json"></label>
    </div>
    <svg role="img" id="plot${i}"></svg>
    <div class="readout">
      <span><b id="count${i}"></b> / ${number.format(t.events.length)} chunks</span>
      ${range ? `<button aria-label="Jump to longest gap in ${id}, ${range}">Jump to gap · ${range}</button>` : ''}
    </div>`
    row.querySelector('strong').textContent = id+' / '+names[i]
    row.querySelector('svg').setAttribute('aria-label',
      `${t.events.length} chunks, ${t.total} code points, maximum pause ${ms(t.gap)} ${range}`)
    if (range) row.querySelector('button').onclick = () => seek(t.from)
    row.querySelector('input').onchange = async e => {
      const file = e.target.files[0]
      if (!file) return
      const request = ++revision
      try {
        if (file.size > 4000000) throw Error('File exceeds 4 MB.')
        const raw = await file.text()
        if (request !== revision) return
        const data = JSON.parse(raw)
        if (data?.kind === 'receipt-commit') return loadPair(data)
        if (file.size > 2000000) throw Error('Single trace exceeds 2 MB.')
        const parsed = summarize(data)
        paired = null
        $('help').textContent = 'These traces are compared independently. ' + importHelp
        traces[i] = parsed
        names[i] = 'Imported · '+number.format(parsed.events.length)+' chunks'
        $('error').textContent = ''
        render()
      } catch (err) {
        if (request !== revision) return
        $('error').textContent = err instanceof SyntaxError ? 'Invalid JSON.' : err.message
        e.target.value = ''
      }
    }
    $('rows').append(row)
  })
  draw()
}

$('play').onclick = () => {
  if (frame) {
    seek(+$('time').value)
    return
  }
  const pos = +$('time').value
  const start = performance.now() - (pos === duration ? 0 : pos)
  $('play').textContent = 'Ⅱ Pause'
  function tick() {
    const now = Math.min(duration, Math.round(performance.now()-start))
    show(now)
    if (now < duration) frame = requestAnimationFrame(tick)
    else stop()
  }
  tick()
}
$('time').oninput = () => seek(+$('time').value)
function download(name, content, type) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], {type}))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

$('peak').onclick = () => seek(paired.at)
$('json').onclick = () => {
  // Reconstruct from validated numbers. Never re-export user metadata.
  const [a,b] = paired.traces
  const data = {version:1, kind:'receipt-commit', received:a.events, committed:b.events}
  download('streamprint-pair.json', JSON.stringify(data), 'application/json')
}
$('save').onclick = () => {
  const panels = traces.map((t,i) => `<g transform="translate(40 ${134+i*248})">
    <text fill="${colors[i]}" font-size="18">${'AB'[i]} / ${names[i]} · First ${ms(t.first)} · Last ${ms(t.end)} · Max gap ${ms(t.gap)}</text>
    <g transform="translate(0 18)">${chart(t,i,1040,180)}</g>
  </g>`)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="630" font-family="monospace">
    <rect width="100%" height="100%" fill="#f6f5ef"/>
    <text x="40" y="62" font-size="34">Streamprint / Visible chunk arrivals (ms)</text>
    ${paired ? `<text x="40" y="94" font-size="16">Receipt to DOM · p95 ${ms(paired.p95)} · max ${ms(paired.max)} · peak backlog ${number.format(paired.peak)} code points</text>` : ''}
    ${panels.join('')}
  </svg>`
  download('streamprint.svg', svg, 'image/svg+xml')
}
window.onresize = draw
$('reset').onclick = () => {
  revision++
  paired = null
  $('help').textContent = demoHelp + ' ' + importHelp
  traces = window.samples.map(summarize)
  names = ['Steady demo', 'Buffered demo']
  $('error').textContent = ''
  render()
}
$('reset').click()

// Synthetic arrivals, real timestamps. Mark a commit after the DOM mutation.
$('run').onclick = async () => {
  revision++
  stop()
  const controls = ['play', 'time', 'save', 'reset', 'run'].map($)
  controls.forEach(el => el.disabled = true)
  $('paired').hidden = true
  $('rows').hidden = true
  $('experiment').hidden = false
  $('incoming').replaceChildren()
  $('written').replaceChildren()
  $('error').textContent = ''
  $('summary').textContent = 'Measuring a synthetic stream in this tab…'
  const priorHelp = $('help').textContent
  $('help').textContent = 'The UI receives one code point at a time and appends a batch every 12. Keep this tab visible for consistent timing.'
  const text = Array.from('Rain taps the glass. A streetlight shivers in the puddles. Then the tram arrives. 🚋')
  const recorder = createStreamprint()
  try {
    let pending = ''
    for (let i = 0; i < text.length; i++) {
      await new Promise(resolve => setTimeout(resolve, 30))
      recorder.receive(text[i])
      $('incoming').append(text[i])
      pending += text[i]
      if ((i+1) % 12 === 0 || i === text.length-1) {
        $('written').append(pending)
        recorder.commit(pending)
        pending = ''
      }
    }
    $('rows').hidden = false
    loadPair(recorder.finish(), true)
  } catch (error) {
    $('rows').hidden = false
    $('help').textContent = priorHelp
    render()
    $('error').textContent = error.message
  } finally {
    $('experiment').hidden = true
    controls.forEach(el => el.disabled = false)
  }
}
