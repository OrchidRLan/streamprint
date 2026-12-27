// Compare text positions independently of the main playback timeline.
// Many positions can share a single receipt timestamp.
function setupClocks() {
  const dialog = $('clocks')
  const slider = $('clockPoint')
  const plot = $('clockFlow')
  const recordings = window.stages
  const trackNames = ['Server','App','DOM']
  const stories = {
    steady:'The server sent each delta as scheduled. The app wrote it immediately.',
    server:'The server held 24 deltas and sent them with the next one.',
    reader:'The browser held a block of bytes for 800 ms before parsing it.',
    ui:'The app held 24 deltas before writing them to the page.',
    frame:'One CPU response, 7 frame batches. Step between 311 and 312.',
    immediate:'Same CPU response. Each of the 256 deltas went straight to the DOM.'
  }
  const runs = {}
  let active, current, geometry, revision = 0
  function prepare(writer,pair) {
    const aligned = alignStages(writer,{pair},256)
    const {codePoints} = aligned.summary
    // Up to 500 billion positions can be represented in a small file.
    // Bound the backdrop only. Always look up the selected point exactly.
    const length = Math.min(128,codePoints)
    const points = Array.from({length},(_,i)=>
      aligned.inspect(1+Math.round(i*(codePoints-1)/Math.max(1,length-1))))
    const last = points.at(-1)
    const end = Math.max(last.serverElapsedMs,last.receiptElapsedMs+last.uiWaitMs)
    const unit = end < 100 ? 2 : end < 1000 ? 10 : 100
    const span = Math.max(1,Math.ceil(end/unit))*unit
    return {points,aligned,span,tracks:[writer,...pair.traces]}
  }
  // Share position and scale only within one experiment. The separate
  // CPU recording has a different text length and a much shorter span.
  function group(keys,point) {
    const span = Math.max(...keys.map(key=>runs[key].span))
    const cursor = {point}
    for (const key of keys) Object.assign(runs[key],{cursor,span})
  }
  const holds = ['steady','server','reader','ui']
  for (const key of holds) {
    runs[key] = prepare(summarize(recordings[key+'-writes']),analyzePair(recordings[key]))
  }
  group(holds,slider.valueAsNumber)
  const cpu = expandClockTrial(window.stories.immediate.received,window.clockTrial)
  const writer = summarize(cpu.writer)
  const policies = ['frame','immediate']
  for (const key of policies) runs[key] = prepare(writer,analyzePair(cpu[key]))
  group(policies,runs.frame.aligned.summary.maxWait.point)

  function draw() {
    if (!dialog.open || !active) return
    const w = plot.clientWidth, h = plot.clientHeight
    if (!w || !h) return
    const {span} = active
    // Reserve a stable label width as the selected event changes. A
    // single event carries at most 10,000,000 code points.
    const digits = Math.min(8,slider.max.length)
    const left = 12+('Server ×'.length+digits)*(w < 420 ? 7 : 8), right = w-9
    const y = h < 100 ? [9,Math.round((h-15)/2),h-24] : [17,Math.round((h-18)/2),h-35]
    const x = time => +(left+(right-left)*time/span).toFixed(2)
    const inks = ['#a6ebcd','#77b6ff','#ff9669']
    const tracks = y.map((v,i)=>`<path d="M${left} ${v}H${right}" stroke="#43516a"/>
      <text id="batchSize${i}" x="0" y="${v+4}" fill="${inks[i]}"></text>`).join('')
    function link(a,b,i) {
      const mid = (y[i]+y[i+1])/2
      return `M${a} ${y[i]}C${a} ${mid} ${b} ${mid} ${b} ${y[i+1]}`
    }
    geometry = p=>{
      const positions = [x(p.serverElapsedMs),x(p.receiptElapsedMs),x(p.receiptElapsedMs+p.uiWaitMs)]
      return {links:[link(positions[0],positions[1],0),link(positions[1],positions[2],1)],
        dots:positions.map((px,i)=>`<circle cx="${px}" cy="${y[i]}" r="4"/>`).join('')}
    }
    const backdrop = active.points.map(geometry)
    const connections = [0,1].map(i=>`<path d="${backdrop.map(g=>g.links[i]).join('')}" stroke="${inks[i+1]}" stroke-opacity=".53" fill="none" stroke-width="1.5"/>`).join('')
    const ticks = [0,.5,1].map((fraction,i)=>{
      if (i === 1 && right-left < 22*ms(span).length) return ''
      return `<text x="${x(fraction*span)}" y="${h-7}" text-anchor="${['start','middle','end'][i]}" fill="#b8c7d5">${ms(fraction*span)}</text>`
    }).join('')
    plot.innerHTML = `<g font-family="monospace" font-size="${w < 420 ? 11 : 13}">${tracks}${connections}${ticks}</g>
      <g id="stageFocus" stroke="#101827" stroke-width="2" fill="#deff63"></g>`
    updatePoint()
  }

  function updatePoint(announce=false) {
    current = active.aligned.inspect(slider.valueAsNumber)
    const {point,serverElapsedMs,receiptElapsedMs,shiftMs,uiWaitMs} = current
    if (active.cursor) active.cursor.point = point
    const focus = geometry(current)
    const path = focus.links.join('')
    $('stageFocus').innerHTML = `<path d="${path}" fill="none" stroke-width="5"/>
      <path d="${path}" fill="none" stroke="#deff63" stroke-width="2.7"/>${focus.dots}`
    const shift = (shiftMs>0 ? '+' : '')+ms(shiftMs)
    $('positionLabel').textContent = point+' / '+slider.max
    $('serverElapsed').textContent = ms(serverElapsedMs)
    $('appElapsed').textContent = ms(receiptElapsedMs)
    $('stageShift').textContent = shift
    $('stageWait').textContent = ms(uiWaitMs)
    $('prevPoint').setAttribute('aria-disabled',String(point===1))
    $('nextPoint').setAttribute('aria-disabled',String(point===+slider.max))
    const sizes = active.tracks.map(track=>track.batchSizeAtOffset(point-1))
    sizes.forEach((n,i)=>{ $('batchSize'+i).textContent = trackNames[i]+' ×'+n })
    const detail = `${point} of ${slider.max}. Server elapsed ${ms(serverElapsedMs)}, app elapsed ${ms(receiptElapsedMs)}, receipt shift ${shift}, UI wait ${ms(uiWaitMs)}. `+
      `Batch sizes in code points. Server ${sizes[0]}, app ${sizes[1]}, DOM ${sizes[2]}.`
    slider.setAttribute('aria-valuetext',detail)
    const coverage = active.points.length < +slider.max ? '128 sampled positions. ' : ''
    plot.setAttribute('aria-label','Server write to app receipt to DOM write. '+coverage+'Selected code point '+detail)
    if (announce) $('clockAnnouncement').textContent = 'Code point '+detail
  }

  function showRun(run,story) {
    active = run
    const custom = !run.cursor
    $('clockError').textContent = ''
    $('clockModes').hidden = custom
    $('clockImported').hidden = !custom
    slider.max = run.aligned.summary.codePoints
    slider.valueAsNumber = run.cursor?.point ?? run.aligned.inspect().point
    dialog.classList.toggle('longPoints',slider.max.length > 6)
    dialog.classList.toggle('longTimes',run.span >= 100000)
    $('stageStory').textContent = story
    draw()
    $('clockAnnouncement').textContent = story+' Code point '+slider.getAttribute('aria-valuetext')
  }
  function choose() {
    revision++
    const mode = $('clockModes').querySelector(':checked').value
    showRun(runs[mode],stories[mode])
  }
  $('clockDemos').onclick = () => {
    choose()
    $('clockModes').querySelector(':checked').focus({preventScroll:true})
  }
  $('clockFiles').onchange = async event => {
    const input = event.target
    const files = [...input.files]
    input.value = ''
    const request = ++revision
    const error = $('clockError')
    error.textContent = ''
    const hint = 'Select one server trace and one browser receipt-commit pair.'
    if (files.length !== 2) {
      error.textContent = hint
      return
    }
    if (files.some(file=>file.size > 4000000)) {
      error.textContent = 'File exceeds 4 MB.'
      return
    }
    let buffers
    try {
      buffers = await Promise.all(files.map(file=>file.arrayBuffer()))
    } catch {
      if (request === revision && dialog.open) error.textContent = 'Could not read the selected files.'
      return
    }
    if (request !== revision || !dialog.open) return
    let recordings
    try {
      recordings = buffers.map(parseRecording)
    } catch {
      error.textContent = 'Invalid recording. Check JSON, times, counts and size limits.'
      return
    }
    const writer = recordings.find(file=>file.trace)?.trace
    const pair = recordings.find(file=>file.pair)?.pair
    if (!writer || !pair) {
      error.textContent = hint
      return
    }
    const [app,dom] = pair.traces
    if (writer.total !== app.total) {
      error.textContent = 'Server and browser code point totals differ.'
      return
    }
    const count = (track,word) => number.format(track.events.length)+' '+word+(track.events.length===1?'':'s')
    const story = [count(writer,'server write'),count(app,'receipt'),count(dom,'DOM write')].join(' · ')
    showRun(prepare(writer,pair),story)
  }
  $('compare').onclick = () => {
    if (frame) seek(+$('time').value)
    // A dialog's close event can arrive after a quick reopen. Invalidate
    // unfinished reads synchronously at the start of each open session.
    revision++
    $('clockError').textContent = ''
    dialog.showModal()
    if (!active) choose()
    else draw()
  }
  $('clockModes').onchange = choose
  slider.oninput = () => updatePoint()
  slider.onkeydown = event => {
    if (event.key === 'Enter' && !event.repeat) updatePoint(true)
  }
  function step(delta) {
    if (slider.valueAsNumber+delta < 1 || slider.valueAsNumber+delta > +slider.max) return
    slider.valueAsNumber += delta
    updatePoint(true)
  }
  $('prevPoint').onclick = () => step(-1)
  $('nextPoint').onclick = () => step(1)
  $('saveAlignment').onclick = () => {
    const {summary,bins} = active.aligned
    const svg = alignmentPrint({...summary,selected:current},bins)
    download('streamprint-alignment.svg',svg,'image/svg+xml')
  }
  $('clocksClose').onclick = () => dialog.close()
  dialog.onclick = event => {
    if (event.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
      dialog.close()
  }
  dialog.onclose = () => {
    if (!dialog.open) $('compare').focus({preventScroll:true})
  }
  new ResizeObserver(draw).observe(plot)
}

setupClocks()
