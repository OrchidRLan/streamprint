const $ = id => document.getElementById(id)
const colors = ['#234ad8', '#c34215']
const number = new Intl.NumberFormat('en-US')
const ms = value => value === null ? 'n/a' : number.format(value) + ' ms'
let traces, names, duration, frame, width
let paired = null, revision = 0
let modelPolicy = 'frame'
let study, trialIndex = 0
const demoHelp = 'B holds 42 synthetic chunks before releasing them. Choose CPU model to compare two ways of displaying one real response, or try Server hold and UI hold to locate a simulated pause.'
const pairHelp = 'Each line links a code point’s arrival to its DOM update. Dark lines mark text still waiting at the cursor. Switch to Backlog for the exact count over time. DOM updates can precede screen paint.'
const scenario = {
  steady:'The server and app passed through 48 synthetic deltas without a deliberate hold.',
  server:'The server held 24 deltas, then sent them with the next one.',
  ui:'The app received text steadily but held 24 deltas before updating the DOM.',
  stories:'One local stories260K run fed two elements in Chromium. “Per delta” appended each piece immediately. “Per frame” grouped arrivals until the next animation frame. Switch policies to compare the same instant. Speed changes replay only. All timings are rounded to milliseconds.',
  trials:'Twelve CPU runs generated the same 256 pieces. Each miniature shows its per-frame queue on the same time and height scales. At 14 ms compare trials 1 and 5, then switch write policies within either trial. Only the two policies within one trial share the same arrivals.',
  live:'This browser appended synthetic text in batches of 12 code points.'
}
const importHelp = 'Import a single trace into either row, or a receipt-commit JSON file into either row to replace both.'

function xAt(time, w) {
  return 10 + (w - 20) * time / duration
}

function axis(w, h) {
  const x = time => xAt(time, w)
  const labelWidth = String(duration).length * 7 + 8
  const ticks = Math.min(duration, (w - 20) / 4 < labelWidth * 1.5 ? 2 : 4)
  let out = ''
  for (let j = 0; j <= ticks; j++) {
    const mark = Math.round(duration * j / ticks)
    const anchor = j === 0 ? 'start' : j === ticks ? 'end' : 'middle'
    out += `<path stroke="#d4d4ca" d="M${x(mark)} 6v${h-28}"/>
      <text font-family="monospace" font-size="11" fill="#56574e" x="${x(mark)}" y="${h-4}" text-anchor="${anchor}">${mark}</text>`
  }
  return out
}

// Only regenerate geometry on import or resize. Export keeps every vector.
function chart(t, i, w, h, interactive = false) {
  const x = time => xAt(time, w)
  const center = h / 2 - 4
  const color = colors[i]
  let out = axis(w, h)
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

const queueInk = '#075f55'
let queueHeight, queueScale
function queueY(n, h) {
  return h - 26 - (h - 36) * n / queueScale
}

function queueChart(w, h, interactive = false) {
  const points = interactive ? plotSteps(paired.steps, w - 20, duration) : paired.steps
  const floor = queueY(0, h)
  let path = `M10 ${floor}`
  for (const [time, n] of points) {
    path += `H${xAt(time,w).toFixed(2)}V${queueY(n,h).toFixed(2)}`
  }
  path += `H${w-10}`
  let out = axis(w,h) + `<path d="${path}" fill="${queueInk}" fill-opacity=".12" stroke="${queueInk}" stroke-width="1.8"/>`
  if (paired.peak) {
    out += `<circle cx="${xAt(paired.at,w)}" cy="${queueY(paired.peak,h)}" r="4.5" fill="${queueInk}" stroke="#f6f5ef" stroke-width="1.5"/>`
  }
  if (interactive) {
    out += `<g id="queueCursor">
      <path d="M0 0V${h-21}" stroke="#20211e"/>
      <circle id="queuePoint" r="3.5" fill="#f6f5ef" stroke="${queueInk}" stroke-width="2"/>
    </g>`
  }
  return out
}

let viewMode = 'flow'
let flowPaths, activeRange
function flowLegend() {
  const total = traces[0].total
  return paired.flow.length === total
    ? 'All '+number.format(total)+(total === 1 ? ' code point' : ' code points')
    : paired.flow.length+' of '+number.format(total)+' code points · Includes longest wait'
}

function flowChart(w, h, interactive = false) {
  const top = 15, bottom = h-36, mid = (bottom+top)/2
  const points = paired.flow
  const x = time => xAt(time,w).toFixed(2)
  const paths = points.map(([a,b]) => `M${x(a)} ${top}C${x(a)} ${mid} ${x(b)} ${mid} ${x(b)} ${bottom}`)
  function dots(track, y) {
    const groups = new Map()
    for (const point of points) {
      const time = point[track]
      groups.set(time, (groups.get(time)||0)+1)
    }
    const scale = w<600 ? .63 : 1
    return Array.from(groups, ([time,n]) =>
      `<circle cx="${x(time)}" cy="${y}" r="${(scale*Math.min(9,1.75+1.2*Math.sqrt(n))).toFixed(2)}" fill="${colors[track]}"/>`).join('')
  }
  if (interactive) {
    flowPaths = paths
    activeRange = null
  }
  return axis(w,h) + `
    <path d="M10 ${top}H${w-10}M10 ${bottom}H${w-10}" stroke="#b7b7ad"/>
    <path d="${paths.join('')}" fill="none" stroke="${queueInk}" stroke-opacity=".62" stroke-width="${w<600?1:1.7}"/>
    ${interactive ? '<path id="waitingLinks" fill="none" stroke="#00483e" stroke-width="2.5"/>' : ''}
    ${dots(0,top)}${dots(1,bottom)}
    ${interactive ? `<path id="flowCursor" d="M0 0V${h-21}" stroke="#20211e"/>` : ''}`
}

// Both tracks preserve order. At a given time the pending sample is a
// contiguous slice between the commit and receipt boundaries.
function showFlow(position, x) {
  $('flowCursor').setAttribute('transform', 'translate('+x+' 0)')
  const first = arrivalsAt(paired.flow, position, 1)
  const last = arrivalsAt(paired.flow, position)
  if (activeRange && activeRange[0] === first && activeRange[1] === last) return
  $('waitingLinks').setAttribute('d', flowPaths.slice(first,last).join(''))
  activeRange = [first,last]
}

function drawDetail() {
  const flow = viewMode === 'flow'
  $('flowTab').setAttribute('aria-pressed', String(flow))
  $('backlogTab').setAttribute('aria-pressed', String(!flow))
  $('flow').toggleAttribute('hidden', !flow)
  $('backlog').toggleAttribute('hidden', flow)
  if (flow) {
    $('flow').innerHTML = flowChart(width,$('flow').clientHeight,true)
    $('flow').setAttribute('aria-label', 'App receipt above, DOM commit below. '+flowLegend()+'. '+report())
    $('queueStats').innerHTML = `<span><span class="origin">● App receipt</span> → <span class="target">● DOM commit</span></span><span>${flowLegend()}</span>`
  } else {
    queueHeight = $('backlog').clientHeight
    $('backlog').innerHTML = queueChart(width,queueHeight,true)
    $('queueStats').textContent = queueReport()
    $('backlog').setAttribute('aria-label', 'Code points waiting for DOM commit. '+queueReport())
  }
}

function show(position) {
  $('time').value = position
  $('clock').textContent = ms(position)
  const x = xAt(position, width)
  let description = ms(position)
  const current = paired?.snapshot(position)
  if (paired) {
    const {waitingCodePoints:waiting,oldestWaitMs} = current
    if (!$('trialPanel').hidden) {
      const run = study.runs[trialIndex].frame
      $('trialGrid').style.setProperty('--moment',100*position/duration+'%')
      $('trialPeak').textContent = `Trial ${trialIndex+1} · ${run.backlogAt(position)} queued at ${ms(position)} · peak ${run.peak}`
    }
    $('reportTime').textContent = 'Snapshot at '+ms(snapshotTime(position))
    const quantity = number.format(waiting) + (waiting === 1 ? ' code point waiting' : ' code points waiting')
    $('queue').textContent = quantity
    $('oldest').textContent = 'Oldest wait '+ms(oldestWaitMs)
    if (viewMode === 'flow') showFlow(position,x)
    else {
      $('queueCursor').setAttribute('transform', 'translate('+x+' 0)')
      $('queuePoint').setAttribute('cy', queueY(waiting,queueHeight))
    }
    description += ', '+quantity
    if (waiting) description += ', oldest wait '+ms(oldestWaitMs)
    if (!$('modelControls').hidden) {
      const received = number.format(current.received.codePoints)
      const committed = number.format(current.committed.codePoints)
      $('modelCounts').textContent = `${received} received · ${committed}/${number.format(traces[0].total)} code points written`
      description += `, ${received} code points received, ${committed} written`
    }
  }
  traces.forEach((t, i) => {
    const count = current ? (i ? current.committed : current.received).chunks : arrivalsAt(t.events, position)
    $('clip'+i).setAttribute('width', count === t.events.length ? width : x)
    $('cursor'+i).setAttribute('transform', 'translate('+x+' 0)')
    const chunks = number.format(count)
    $('count'+i).textContent = chunks
    description += `, ${'AB'[i]} ${chunks} ${count === 1 ? 'chunk' : 'chunks'}`
  })
  $('time').setAttribute('aria-valuetext', description)
}

function draw() {
  if ($('rows').hidden) return
  width = $('rows').clientWidth
  const height = $('plot0').clientHeight
  if (paired) drawDetail()
  traces.forEach((t, i) => {
    $('plot'+i).innerHTML = chart(t, i, width, height, true)
  })
  show(+$('time').value)
}

function stop() {
  cancelAnimationFrame(frame)
  frame = null
  $('inspection').textContent = ''
  $('play').textContent = '▶ Replay'
}

function seek(position) {
  stop()
  show(position)
  if (position < duration) $('play').textContent = '▶ Resume'
}

// A jump keeps focus on the button. Announce its result once, without
// turning playback or every slider step into a live region update.
function jumpTo(position) {
  seek(position)
  $('inspection').textContent = $('time').getAttribute('aria-valuetext')
}

function loadPair(analysis, source = 'custom', position) {
  $('recording').value = source
  if (position === undefined) viewMode = 'flow'
  paired = analysis
  traces = paired.traces
  names = ['App receipt', 'DOM commit']
  $('help').textContent = (scenario[source] ? scenario[source] + ' ' : '') + pairHelp
  render(position)
}

// All miniatures describe the measured frame policy, even when inspecting
// the immediate writes. Share both axes so the shapes remain comparable.
function prepareStudy() {
  const runs = expandTrials(window.stories.immediate.received,window.storyTrials)
    .map(run=>({immediate:analyzePair(run.immediate),frame:analyzePair(run.frame)}))
  const end = Math.max(...runs.map(run=>run.frame.traces[1].end))
  const peak = Math.max(...runs.map(run=>run.frame.peak))
  for (const [index,{frame}] of runs.entries()) {
    const label = document.createElement('label')
    const number = index+1
    const path = frame.steps.map(([ms,count])=>'H'+ms+'V'+(30-28*count/peak).toFixed(2)).join('')
    label.innerHTML = `<input type="radio" name="trial" value="${number}"
      aria-label="Trial ${number}, per-frame peak ${frame.peak} code points">
      <span><i><svg aria-hidden="true" viewBox="0 0 ${end} 32" preserveAspectRatio="none">
        <path d="M0 30${path}H${end}" fill="currentColor" fill-opacity=".2" stroke="currentColor" vector-effect="non-scaling-stroke"/>
      </svg></i>${String(number).padStart(2,'0')}</span>`
    label.querySelector('input').onchange = () => {
      trialIndex = index
      showModel(modelPolicy)
    }
    $('trialGrid').append(label)
  }
  return {runs,end,peak}
}

function showModel(policy, initial = false) {
  const trials = $('recording').value === 'trials'
  modelPolicy = policy
  for (const name of ['immediate','frame']) {
    $(name+'Policy').setAttribute('aria-pressed',String(name === policy))
  }
  if (initial) {
    trialIndex = 0
    viewMode = trials ? 'backlog' : 'flow'
    $('speed').value = '0.05'
  } else revision++ // Changing trial or policy supersedes a pending import.
  if (trials) {
    study ??= prepareStudy()
    const run = study.runs[trialIndex]
    $('trialGrid').querySelectorAll('input')[trialIndex].checked = true
    return loadPair(run[policy],'trials',initial ? 14 : +$('time').value)
  }
  loadPair(analyzePair(window.stories[policy]),'stories',initial ? 50 : +$('time').value)
}

function report() {
  const [a,b] = traces
  const selected = $('recording').value
  if (paired && (selected === 'stories' || selected === 'trials')) {
    const policy = modelPolicy === 'frame' ? 'Per frame' : 'Per delta'
    const title = selected === 'trials' ? `Trial ${trialIndex+1} of ${study.runs.length} · stories260K on CPU.`
      : `stories260K on CPU · ${a.events.length} arrivals.`
    return `${title}\n${policy} · ${b.events.length} writes · ${ms(paired.p95)} p95 wait.`
  }
  if (paired && Object.hasOwn(window.loopback,selected)) {
    return `The longest gap was ${ms(a.gap)} at receipt and ${ms(b.gap)} at the DOM. The p95 UI wait was ${ms(paired.p95)}.`
  }
  return paired
    ? `At least 95% of code points reached the DOM within ${ms(paired.p95)} of receipt. Longest wait: ${ms(paired.max)}.`
    : a.gap === null || b.gap === null
      ? 'At least two chunks per trace are needed to compare pauses.'
      : `Last chunks arrived ${ms(Math.abs(a.end-b.end))} apart. Longest pause: ${ms(a.gap)} in A, ${ms(b.gap)} in B.`
}

function queueReport() {
  return paired.peak
    ? `Peak ${number.format(paired.peak)} at ${ms(paired.at)} · Nonempty for ${ms(paired.nonemptyMs)}`
    : 'Every code point was committed in the same millisecond it arrived.'
}

// A shared comparison axis may continue past this policy's last DOM write.
// Keep the snapshot reproducible on the individual JSON saved by Save pair.
function snapshotTime(position) {
  return Math.min(position, traces[1].end)
}

function showDiagnosis() {
  $('diagnosis').hidden = !paired
  if (!paired) return
  const {receiptMs,waitMs,commitMs} = firstWrite(paired)
  $('firstTime').textContent = ms(commitMs)
  $('firstReceipt').textContent = ms(receiptMs)+' to receipt'
  $('firstWait').textContent = '+ '+ms(waitMs)+' in app'
  $('firstStrip').hidden = !commitMs
  $('firstFill').style.width = (commitMs ? 100 * receiptMs / commitMs : 0)+'%'
  const gap = longestDomGap(paired)
  $('gapStrip').hidden = !gap
  $('gapTitle').textContent = gap ? 'Longest DOM gap' : 'DOM writes'
  $('gapRange').textContent = ''
  $('gapCounts').textContent = ''
  if (!gap) {
    $('gapWait').textContent = traces[1].gap === null
      ? 'Only one DOM write was recorded.' : 'All DOM writes share one timestamp.'
    return
  }
  const {startMs,endMs,durationMs,nonemptyMs,waitingAtStartCodePoints,
    receivedInsideCodePoints,receivedAtEndCodePoints} = gap
  $('gapRange').textContent = number.format(startMs)+' → '+ms(endMs)
  $('gapWait').textContent = nonemptyMs
    ? 'Text waiting for '+(nonemptyMs === durationMs ? 'all ' : number.format(nonemptyMs)+' of ')+ms(durationMs)
    : 'Queue empty for all '+ms(durationMs)
  $('gapCounts').textContent = 'Code points · '+number.format(waitingAtStartCodePoints)+' queued at start · '+
    number.format(receivedInsideCodePoints)+'\u00a0arrived during the gap · '+number.format(receivedAtEndCodePoints)+' at the end'
  // No DOM writes occur inside the interval. Once nonempty, the queue stays
  // nonempty through the rest of the gap, so the fill ends at the right edge.
  $('gapFill').style.width = (100 * nonemptyMs / durationMs)+'%'
}

function render(position) {
  // A pending file read can finish while the previous print is open.
  if ($('posterDialog').open) $('posterDialog').close()
  stop()
  duration = Math.max(1, ...traces.map(t => t.end))
  queueScale = paired?.peak || 1
  const model = $('recording').value === 'stories'
  const trials = $('recording').value === 'trials'
  $('trialPanel').hidden = !trials
  $('modelControls').hidden = !model && !trials
  if (trials) {
    duration = study.end
    queueScale = study.peak
  } else if (model) {
    // The immediate element finished first. Keep both axes aligned through
    // the final frame so a policy change never moves the same receipt.
    duration = Math.max(...Object.values(window.stories).map(run => run.committed.at(-1)[0]))
  }
  $('time').max = duration
  $('time').value = position ?? duration
  if (position < duration) $('play').textContent = '▶ Resume'
  $('paired').hidden = !paired
  showDiagnosis()
  $('peak').hidden = !paired?.peak
  $('backlog').replaceChildren()
  $('flow').replaceChildren()
  $('error').textContent = ''
  $('summary').textContent = report()
  traces.forEach((t, i) => {
    const id = 'AB'[i]
    const range = t.gap ? ms(t.from) + ' → ' + ms(t.from+t.gap) : ''
    $('fileError'+i).textContent = ''
    $('title'+i).textContent = id+' / '+names[i]
    $('first'+i).textContent = 'First '+ms(t.first)
    $('last'+i).textContent = 'Last '+ms(t.end)
    $('gap'+i).textContent = 'Gap '+ms(t.gap)
    $('total'+i).textContent = number.format(t.events.length)
    $('plot'+i).setAttribute('aria-label',
      `${t.events.length} chunks, ${t.total} code points, maximum pause ${ms(t.gap)} ${range}`)
    const jump = $('jump'+i)
    jump.hidden = !range
    jump.textContent = 'Jump to gap · '+range
    jump.setAttribute('aria-label', 'Jump to longest gap in '+id+', '+range)
  })
  draw()
}

async function importRecording(i, input) {
  const file = input.files[0]
  if (!file) return
  const request = ++revision
  // Allow reselecting the same file and discard its name from the control.
  input.value = ''
  $('error').textContent = ''
  $('fileError0').textContent = $('fileError1').textContent = ''
  const alert = $('fileError'+i)
  if (file.size > 4000000) {
    alert.textContent = 'File exceeds 4 MB.'
    return
  }
  let raw
  try {
    raw = await file.arrayBuffer()
  } catch {
    // A native read error can include a local path.
    if (request === revision) alert.textContent = 'Could not read the selected file.'
    return
  }
  if (request !== revision) return
  let recording
  try {
    recording = parseRecording(raw)
  } catch (err) {
    alert.textContent = err.message
    return
  }
  if (recording.pair) return loadPair(recording.pair)
  if (paired) names = ['Prior app receipt', 'Prior DOM commit']
  paired = null
  $('recording').value = 'custom'
  $('help').textContent = 'These traces are compared independently. ' + importHelp
  traces[i] = recording.trace
  const n = recording.trace.events.length
  names[i] = 'Imported · '+number.format(n)+(n === 1 ? ' chunk' : ' chunks')
  render()
}

// Keep the same controls across renders. File selection and delayed reads
// should never drop keyboard focus or pull it back from another control.
$('fileHint').textContent = importHelp
for (const [i,id] of ['A','B'].entries()) {
  const row = document.createElement('section')
  row.className = 'row'
  row.style.setProperty('--ink', colors[i])
  row.setAttribute('aria-labelledby', 'title'+i)
  row.innerHTML = `<div class="info">
    <strong id="title${i}"></strong>
    <div class="stats"><span id="first${i}"></span><span id="last${i}"></span><b id="gap${i}"></b></div>
    <label class="upload">↑ Import ${id}<input id="import${i}" type="file" accept=".json" aria-describedby="fileError${i} fileHint"></label>
  </div>
  <div class="upload-error" role="alert" id="fileError${i}"></div>
  <svg role="img" id="plot${i}"></svg>
  <div class="readout">
    <span><b id="count${i}"></b> / <span id="total${i}"></span> chunks</span>
    <button id="jump${i}"></button>
  </div>`
  $('rows').append(row)
  $('jump'+i).onclick = () => jumpTo(traces[i].from)
  $('import'+i).onchange = event => importRecording(i,event.target)
}

function play() {
  const pos = +$('time').value
  $('inspection').textContent = ''
  const speed = $('modelControls').hidden ? 1 : +$('speed').value
  const offset = pos === duration ? 0 : pos
  const start = performance.now()
  $('play').textContent = 'Ⅱ Pause'
  function tick() {
    const now = Math.min(duration, offset+Math.round((performance.now()-start)*speed))
    show(now)
    if (now < duration) frame = requestAnimationFrame(tick)
    else stop()
  }
  tick()
}
$('play').onclick = () => frame ? seek(+$('time').value) : play()
$('speed').onchange = () => {
  if (!frame) return
  stop()
  play()
}
for (const policy of ['immediate','frame']) {
  $(policy+'Policy').onclick = () => showModel(policy)
}
$('time').oninput = () => seek(+$('time').value)
// Some browsers only expose the numeric value of a native range control
// even when aria-valuetext is supplied. Offer the same readout on demand.
$('time').onkeydown = event => {
  if (event.key === 'Enter' && !event.repeat) {
    event.preventDefault()
    jumpTo(+$('time').value)
  }
}
function inspect(event) {
  const svg = event.target.closest('svg')
  if (!svg) return
  const x = event.clientX - svg.getBoundingClientRect().left
  const fraction = Math.max(0, Math.min(1, (x - 10) / (width - 20)))
  seek(Math.round(fraction * duration))
}
$('rows').onclick = inspect
$('backlog').onclick = inspect
$('flow').onclick = inspect
for (const mode of ['flow','backlog']) {
  $(mode+'Tab').onclick = () => {
    viewMode = mode
    drawDetail()
    show(+$('time').value)
  }
}

function download(name, content, type) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], {type}))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

const posterDialog = $('posterDialog')
const pngButton = $('posterPng')
const posterMotion = matchMedia('(prefers-reduced-motion: no-preference)')

// Prepare the bitmap before the click so the download stays inside the
// user's gesture. A replaced preview must never enable a stale download.
async function preparePng(svg,preview,name) {
  const current = () => posterDialog.open && preview.isConnected
  pngButton.disabled = true
  pngButton.onclick = null
  pngButton.setAttribute('aria-busy','true')
  $('posterStatus').textContent = '1080 × 1350 px'
  let url
  try {
    url = URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}))
    const image = new Image()
    image.src = url
    await image.decode()
    if (!current()) return
    const canvas = document.createElement('canvas')
    canvas.width = 1080
    canvas.height = 1350
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height)
    const png = await new Promise(resolve => canvas.toBlob(resolve,'image/png'))
    canvas.width = canvas.height = 0
    if (!current()) return
    if (!png || !png.size || png.type !== 'image/png') throw Error('PNG unavailable')
    pngButton.onclick = () => download(name+'.png',png)
    pngButton.disabled = false
  } catch {
    if (current()) $('posterStatus').textContent = 'PNG unavailable · Use SVG'
  } finally {
    if (url) URL.revokeObjectURL(url)
    if (current()) pngButton.removeAttribute('aria-busy')
  }
}

function posterNode(svg) {
  const doc = new DOMParser().parseFromString(svg,'image/svg+xml')
  return document.importNode(doc.documentElement,true)
}

function previewPoster() {
  // Keep the exact SVG behind the preview. Only analyzed numbers reach
  // the renderer, never raw file contents, file names or extra metadata.
  const light = $('paper').checked
  const svg = renderDial(paired,light)
  // Keep one container per palette. Replacing its child during playback
  // leaves an in-flight encode of the static PNG valid.
  const preview = document.createElement('div')
  const still = posterNode(svg)
  const play = $('posterPlay')
  const save = $('posterReplay')
  const name = light ? 'streamprint-paper' : 'streamprint-night'
  const pair = paired
  let replay
  const motionSvg = () => replay ??= renderDial(pair,light,true)
  function stop() {
    if (!preview.isConnected) return
    preview.replaceChildren(still)
    play.textContent = posterMotion.matches ? '▶ Play 4 s' : 'Motion off'
    play.setAttribute('aria-disabled',String(!posterMotion.matches))
  }
  $('posterPreview').replaceChildren(preview)
  $('posterMotion').hidden = pair.traces[1].end === 0
  posterMotion.onchange = stop
  stop()
  play.onclick = () => {
    if (!posterMotion.matches || preview.firstChild !== still) return stop()
    const animation = posterNode(motionSvg())
    animation.querySelector('.sp-hand').onanimationend = () => {
      if (animation.isConnected) stop()
    }
    preview.replaceChildren(animation)
    play.textContent = '■ Stop'
  }
  $('posterSave').onclick = () => download(name+'.svg',svg,'image/svg+xml')
  save.onclick = () => download(name+'-replay.svg',motionSvg(),'image/svg+xml')
  preparePng(svg,preview,name)
}
$('palette').onchange = previewPoster
$('poster').onclick = () => {
  if (!paired) return
  if (frame) seek(+$('time').value)
  posterDialog.showModal()
  previewPoster()
}
$('posterClose').onclick = () => posterDialog.close()
posterDialog.onclose = () => {
  if (posterDialog.open) return
  $('posterSave').onclick = null
  $('posterPlay').onclick = null
  $('posterReplay').onclick = null
  posterMotion.onchange = null
  pngButton.onclick = null
  pngButton.disabled = true
  pngButton.removeAttribute('aria-busy')
  $('posterPreview').replaceChildren()
}
posterDialog.onclick = event => {
  if (event.target !== posterDialog) return
  const r = posterDialog.getBoundingClientRect()
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
    posterDialog.close()
}

$('peak').onclick = () => jumpTo(paired.at)
$('markdown').onclick = () => {
  if (!paired || $('diagnosis').hidden) return
  const position = +$('time').value
  if (frame) seek(position)
  const result = createReport({pair:paired},[],snapshotTime(position))
  download('streamprint-report.md',reportMarkdown(result)+'\n','text/markdown;charset=utf-8')
}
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
  const queuePanel = paired ? `<g transform="translate(40 625)">
    <text fill="${queueInk}" font-size="18">DOM backlog · Code points waiting · Nonempty for ${ms(paired.nonemptyMs)}</text>
    <g transform="translate(0 15)">${queueChart(1040,130)}</g>
  </g>` : ''
  const flowPanel = paired ? `<g transform="translate(40 824)">
    <text fill="${queueInk}" font-size="16">App receipt → DOM commit · ${flowLegend()}</text>
    <g transform="translate(0 14)">${flowChart(1040,160)}</g>
  </g>` : ''
  const height = paired ? 1030 : 630
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="${height}" viewBox="0 0 1120 ${height}" font-family="monospace">
    <title>Streamprint / ${paired ? 'Receipt to DOM and backlog' : 'Visible chunk arrivals'}</title>
    <desc>${report()}${paired ? ' '+queueReport() : ''}</desc>
    <rect width="100%" height="100%" fill="#f6f5ef"/>
    <text x="40" y="62" font-size="34">Streamprint / Visible chunk arrivals (ms)</text>
    ${paired ? `<text x="40" y="94" font-size="16">Receipt to DOM · p95 ${ms(paired.p95)} · max ${ms(paired.max)} · peak backlog ${number.format(paired.peak)} code points</text>` : ''}
    ${panels.join('')}
    ${queuePanel}
    ${flowPanel}
  </svg>`
  download('streamprint.svg', svg, 'image/svg+xml')
}
window.onresize = draw
function chooseRecording() {
  revision++
  const source = $('recording').value
  if (source === 'stories' || source === 'trials') return showModel('frame',true)
  if (Object.hasOwn(window.loopback,source)) return loadPair(analyzePair(window.loopback[source]),source)
  paired = null
  $('help').textContent = demoHelp + ' ' + importHelp
  traces = window.samples.map(summarize)
  names = ['Steady demo', 'Buffered demo']
  $('error').textContent = ''
  render()
}
$('recording').onchange = chooseRecording
$('recording').value = 'http'
chooseRecording()

// Synthetic arrivals, real timestamps. Mark a commit after the DOM mutation.
$('run').onclick = async () => {
  if ($('run').getAttribute('aria-disabled') === 'true') return
  $('run').setAttribute('aria-disabled','true')
  revision++
  stop()
  const controls = ['play', 'time', 'save', 'recording', 'compare'].map($)
  controls.forEach(el => el.disabled = true)
  $('paired').hidden = true
  $('diagnosis').hidden = true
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
    loadPair(analyzePair(recorder.finish()), 'live')
  } catch (error) {
    $('rows').hidden = false
    $('help').textContent = priorHelp
    render()
    $('error').textContent = error.message
  } finally {
    $('experiment').hidden = true
    controls.forEach(el => el.disabled = false)
    $('run').removeAttribute('aria-disabled')
  }
}
