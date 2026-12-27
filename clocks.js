// Compare text positions independently of the main playback timeline.
// Many positions can share a single receipt timestamp.
function setupClocks() {
  const dialog = $('clocks')
  const slider = $('clockPoint')
  const plot = $('clockFlow')
  const recordings = window.stages
  const stories = {
    steady:'The server sent each delta as scheduled. The app wrote it immediately.',
    server:'The server held 24 deltas and sent them with the next one.',
    reader:'The browser held a block of bytes for 800 ms before parsing it.',
    ui:'The app held 24 deltas before writing them to the page.'
  }
  const runs = {}
  let span = 0, active, current, geometry
  for (const key of Object.keys(stories)) {
    const pair = analyzePair(recordings[key])
    const writer = summarize(recordings[key+'-writes'])
    const aligned = alignStages(writer,{pair},256)
    const {codePoints} = aligned.summary
    const points = Array.from({length:codePoints},(_,i)=>aligned.inspect(i+1))
    const last = points.at(-1)
    span = Math.max(span,last.serverElapsedMs,last.receiptElapsedMs+last.uiWaitMs)
    runs[key] = {points,aligned}
  }
  // All four recordings share one duration scale. Server and browser
  // elapsed times each start at the first text on their own clock.
  span = Math.ceil(span/100)*100

  function draw() {
    if (!dialog.open || !active) return
    const w = plot.clientWidth, h = plot.clientHeight
    if (!w || !h) return
    const left = w < 420 ? 51 : 76, right = w-9
    const y = [17, Math.round((h-18)/2), h-35]
    const x = time => +(left+(right-left)*time/span).toFixed(2)
    const head = ['Server','App','DOM']
    const inks = ['#a6ebcd','#77b6ff','#ff9669']
    const tracks = y.map((v,i)=>`<path d="M${left} ${v}H${right}" stroke="#43516a"/>
      <text x="0" y="${v+4}" fill="${inks[i]}">${head[i]}</text>`).join('')
    function link(a,b,i) {
      const mid = (y[i]+y[i+1])/2
      return `M${a} ${y[i]}C${a} ${mid} ${b} ${mid} ${b} ${y[i+1]}`
    }
    geometry = active.points.map(p=>{
      const positions = [x(p.serverElapsedMs),x(p.receiptElapsedMs),x(p.receiptElapsedMs+p.uiWaitMs)]
      return {links:[link(positions[0],positions[1],0),link(positions[1],positions[2],1)],
        dots:positions.map((px,i)=>`<circle cx="${px}" cy="${y[i]}" r="4"/>`).join('')}
    })
    const connections = [0,1].map(i=>`<path d="${geometry.map(g=>g.links[i]).join('')}" stroke="${inks[i+1]}" stroke-opacity=".53" fill="none" stroke-width="1.5"/>`).join('')
    const ticks = [0,.5,1].map((fraction,i)=>`<text x="${x(fraction*span)}" y="${h-7}" text-anchor="${['start','middle','end'][i]}" fill="#b8c7d5">${ms(fraction*span)}</text>`).join('')
    plot.innerHTML = `<g font-family="monospace" font-size="${w < 420 ? 11 : 13}">${tracks}${connections}${ticks}</g>
      <g id="stageFocus" stroke="#101827" stroke-width="2" fill="#deff63"></g>`
    updatePoint()
  }

  function updatePoint(announce=false) {
    current = active.points[slider.valueAsNumber-1]
    const {point,serverElapsedMs,receiptElapsedMs,shiftMs,uiWaitMs} = current
    const focus = geometry[point-1]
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
    $('nextPoint').setAttribute('aria-disabled',String(point===active.points.length))
    const detail = `${point} of ${slider.max}. Server elapsed ${ms(serverElapsedMs)}, app elapsed ${ms(receiptElapsedMs)}, receipt shift ${shift}, UI wait ${ms(uiWaitMs)}.`
    slider.setAttribute('aria-valuetext',detail)
    plot.setAttribute('aria-label','Server write to app receipt to DOM write. Selected code point '+detail)
    if (announce) $('clockAnnouncement').textContent = 'Code point '+detail
  }

  function choose() {
    const mode = $('clockModes').querySelector(':checked').value
    active = runs[mode]
    slider.max = active.points.length
    $('stageStory').textContent = stories[mode]
    draw()
    $('clockAnnouncement').textContent = stories[mode]+' Code point '+slider.getAttribute('aria-valuetext')
  }
  $('compare').onclick = () => {
    if (frame) seek(+$('time').value)
    dialog.showModal()
    choose()
  }
  $('clockModes').onchange = choose
  slider.oninput = () => updatePoint()
  slider.onkeydown = event => {
    if (event.key === 'Enter' && !event.repeat) updatePoint(true)
  }
  function step(delta) {
    if (slider.valueAsNumber+delta < 1 || slider.valueAsNumber+delta > active.points.length) return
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
