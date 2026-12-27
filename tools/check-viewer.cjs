// Run with Playwright and Chromium installed. The viewer loads from file://.
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {readFile} = require('node:fs/promises')
const {pathToFileURL} = require('node:url')
const {resolve} = require('node:path')
const {setTimeout:wait} = require('node:timers/promises')
const {chromium} = require('playwright')
const {checkPosterPng} = require('./check-png.cjs')
const {checkReport,checkFirstWrite} = require('./check-report.cjs')
const {checkStudy} = require('./check-study.cjs')
const {checkClocks} = require('./check-clocks.cjs')
const {checkReplay,checkPosterReplay} = require('./check-replay.cjs')
const standalone = Boolean(process.argv[2])
const entry = pathToFileURL(standalone ? resolve(process.argv[2]) : resolve(__dirname, '../index.html')).href

async function delayNextPng(page) {
  await page.evaluate(()=>{
    delete window.finishBitmap
    const encode = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function(callback,type) {
      HTMLCanvasElement.prototype.toBlob = encode
      encode.call(this,blob=>{ window.finishBitmap = ()=>callback(blob) },type)
    }
  })
}

async function check(browser, width) {
  const touch = width <= 390
  const page = await browser.newPage({viewport:{width, height:900},hasTouch:touch})
  // This suite can trigger 11 anchor downloads in under one second on
  // touch emulation. Pace groups of exports so Chromium accepts each one.
  const downloads = []
  page.on('download',()=>downloads.push(Date.now()))
  async function paceExports() {
    const fifthLast = downloads.at(-5)
    if (fifthLast && fifthLast+1050 > Date.now()) await wait(fifthLast+1050-Date.now())
  }
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (request.url().startsWith('http')) errors.push('Unexpected network request')
    if (standalone && request.url().startsWith('file:') && request.url() !== entry)
      errors.push('Standalone viewer requested a second file')
  })
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.context().setOffline(true)
  page.setDefaultTimeout(10000)
  await page.goto(entry)
  if (standalone) {
    assert.equal(await page.locator('script[src]').count(), 0)
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
    assert.match(csp,/default-src 'none';/)
    assert.match(csp,/img-src blob:;/)
    assert(!/https?:|data:|connect-src/.test(csp))
  }
  await page.waitForSelector('#plot0')
  assert(await page.locator('#plot0 use').first().evaluate(el => el.getBBox().width > 0))
  const upload = (data, row=0) => page.locator('input[type=file]').nth(row).setInputFiles({
    name:'private.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(data))
  })
  async function download(selector) {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)])
    return readFile(await file.path(), 'utf8')
  }
  const fits = async () => assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  const focused = () => page.evaluate(() => document.activeElement.id)
  await fits()
  assert(!await page.isVisible('#poster'))
  assert(!await page.isVisible('#diagnosis'))
  await checkClocks(page,touch)
  await paceExports()
  for (const mode of ['steady','server','ui']) {
    await page.selectOption('#recording',mode)
    await fits()
    const path = resolve(__dirname,'../examples/loopback/'+mode+'.json')
    const example = await readFile(path,'utf8')
    assert.deepEqual(JSON.parse(await download('#json')),JSON.parse(example))
    assert.match(await page.getAttribute('#flow','aria-label'), /All 48 code points/)
    assert(!await page.isVisible('#backlog'))
    assert(await page.isVisible('#flow'))
    const gapWidth = () => page.locator('#gapStrip').evaluate(el=>el.offsetWidth)
    const finalWidth = await gapWidth()
    if (touch) {
      const small = await page.locator('button:visible,select:visible,.upload:visible,#time').evaluateAll(
        controls => controls.filter(el => el.offsetHeight < 44 || el.offsetWidth < 44).map(el => el.id))
      assert.deepEqual(small,[])
      await page.locator('#flow').tap()
    } else await page.locator('#flow').click()
    assert.equal(await gapWidth(),finalWidth)
    const waiting = await page.textContent('#queue')
    if (mode === 'ui') {
      assert.match(waiting,/^1[12] code points/)
      assert(await page.getAttribute('#waitingLinks','d'))
      assert.equal(await page.textContent('#gapWait'),'Text waiting for 812 of 846 ms')
      assert.match(await page.textContent('#gapCounts'),/24\sarrived during the gap · 1 at the end/)
      const ratio = await page.locator('#gapFill').evaluate(el=>
        el.getBoundingClientRect().width/el.parentNode.getBoundingClientRect().width)
      assert(Math.abs(ratio - 812/846) < .001)
    } else if (mode === 'server') {
      assert.equal(waiting,'0 code points waiting')
      assert.equal(await page.getAttribute('#waitingLinks','d'),'')
      assert.equal(await page.textContent('#gapWait'),'Queue empty for all 848 ms')
      assert.match(await page.textContent('#gapCounts'),/0\sarrived during the gap · 25 at the end/)
      assert.equal(await page.locator('#gapFill').evaluate(el=>el.offsetWidth),0)
    }
    await page.click('#backlogTab')
    assert.equal(await page.getAttribute('#backlogTab','aria-pressed'),'true')
    assert(!await page.isVisible('#flow'))
    assert(await page.isVisible('#backlog'))
    assert.equal(await page.textContent('#queue'), waiting)
    await page.click('#flowTab')
    assert(!await page.isVisible('#backlog'))
    assert.equal(await page.textContent('#queue'), waiting)
    if (width === 1280) {
      // Reproduce the same instant through the CLI and the offline viewer.
      const {at} = JSON.parse(execFileSync(process.execPath, [
        resolve(__dirname,'../report.js'),path,'--at-ms','812','--json'
      ],{timeout:10000,encoding:'utf8'}))
      await page.locator('#time').evaluate((el,t) => {
        el.value=t
        el.dispatchEvent(new Event('input'))
      },at.timeMs)
      assert.equal(await page.textContent('#count0'),String(at.received.chunks))
      assert.equal(await page.textContent('#count1'),String(at.committed.chunks))
      assert.equal(parseInt(await page.textContent('#queue')),at.waitingCodePoints)
      assert.equal(await page.textContent('#oldest'),'Oldest wait '+(at.oldestWaitMs === null ? 'n/a' : at.oldestWaitMs+' ms'))
      await checkReport(page,JSON.parse(example),812,touch)
    }
    if (mode === 'ui') {
      await paceExports()
      const dialog = page.getByRole('dialog',{name:'Timing poster'})
      const preview = page.locator('#posterPreview svg')
      const time = await page.inputValue('#time')
      if (touch) await page.locator('#poster').tap()
      else await page.locator('#poster').press('Enter')
      await dialog.waitFor()
      assert.equal(await focused(),'posterClose')
      assert.equal(await preview.getAttribute('viewBox'),'0 0 1080 1350')
      assert.match(await preview.locator('desc').textContent(),/747 ms/)
      const checkPaper = await checkPosterReplay(page,path,touch)
      assert.equal(await download('#posterSave'),await readFile(resolve(__dirname,'../examples/prints/ui.svg'),'utf8'))
      await checkPosterPng(page,'night',touch)
      // Hold the next encode until a different palette has finished.
      if (width === 1280) await delayNextPng(page)
      if (touch) await dialog.getByText('Paper',{exact:true}).tap()
      else {
        await page.locator('#posterClose').focus()
        await page.keyboard.press('Tab')
        await page.keyboard.press('ArrowRight')
      }
      assert(await page.isChecked('#paper'))
      await paceExports()
      await checkPaper()
      const paper = execFileSync(process.execPath,[resolve(__dirname,'../print.js'),path,'--paper'],
        {timeout:10000,encoding:'utf8'})
      assert.equal(await download('#posterSave'),paper)
      assert.equal(await preview.locator('rect').getAttribute('fill'),'#fbf8ef')
      if (width === 1280) {
        await page.waitForFunction(()=>!!window.finishBitmap)
        assert(await page.isDisabled('#posterPng'))
        await dialog.getByText('Night',{exact:true}).click()
        await page.waitForSelector('#posterPng:enabled')
        await page.evaluate(()=>window.finishBitmap())
        await checkPosterPng(page,'night',touch)
        await dialog.getByText('Paper',{exact:true}).click()
      }
      await checkPosterPng(page,'paper',touch)
      if (width === 320) {
        for (const [w,h] of [[320,568],[568,320],[500,520],[320,900]]) {
          await page.setViewportSize({width:w,height:h})
          assert(await dialog.evaluate(d => d.scrollWidth===d.clientWidth && d.scrollHeight===d.clientHeight))
          const box = await preview.boundingBox()
          assert(Math.abs(box.width/box.height-.8)<.001)
          assert(await dialog.locator('button,#palette span').evaluateAll(
            controls=>controls.every(el=>el.offsetWidth>=44 && el.offsetHeight>=44)))
        }
        // Bitmap encoding is optional. A failed encode must leave the
        // current SVG usable, with no earlier PNG attached to the button.
        await page.setViewportSize({width:320,height:568})
        await page.evaluate(()=>{
          const encode = HTMLCanvasElement.prototype.toBlob
          HTMLCanvasElement.prototype.toBlob = function(callback) {
            HTMLCanvasElement.prototype.toBlob = encode
            callback(null)
          }
        })
        await dialog.getByText('Night',{exact:true}).tap()
        await dialog.getByRole('status').filter({hasText:'PNG unavailable'}).waitFor()
        assert(await dialog.evaluate(d=>d.scrollHeight===d.clientHeight))
        assert(await page.isDisabled('#posterPng'))
        assert(await page.locator('#posterPng').evaluate(button=>!button.onclick))
        assert.equal(await download('#posterSave'),await readFile(resolve(__dirname,'../examples/prints/ui.svg'),'utf8'))
        await dialog.getByText('Paper',{exact:true}).tap()
        await page.waitForSelector('#posterPng:enabled')
        assert.equal(await page.textContent('#posterStatus'),'1080 × 1350 px')
        await page.setViewportSize({width:320,height:900})
      }
      await page.keyboard.press('Escape')
      await dialog.waitFor({state:'hidden'})
      await preview.waitFor({state:'detached'})
      assert(await page.locator('#posterPng').evaluate(button=>button.disabled && !button.onclick))
      assert(await page.locator('#posterReplay,#posterPlay').evaluateAll(buttons=>buttons.every(b=>!b.onclick)))
      assert.equal(await focused(),'poster')
      assert.equal(await page.inputValue('#time'),time)
      // Opening the print pauses an active replay. Dismissing it leaves
      // the recording at the moment when the preview opened.
      await page.locator('#time').press('Home')
      if (width === 1280) await delayNextPng(page)
      await page.locator('#play').press('Enter')
      await page.locator('#poster').press('Enter')
      await dialog.waitFor()
      const paused = await page.inputValue('#time')
      assert.match(await page.textContent('#play'),/Resume/)
      if (width === 1280) await page.waitForFunction(()=>!!window.finishBitmap)
      await page.click('#posterPlay')
      assert(await page.isVisible('#posterPreview .sp-hand'))
      await page.click('#posterClose')
      assert.equal(await page.inputValue('#time'),paused)
    }
  }
  await paceExports()
  await checkStudy(page,touch)
  await paceExports()
  // The same model response went to two DOM elements in one tab. Changing
  // policies should preserve both the receipt plot and the instant inspected.
  await page.selectOption('#recording','stories')
  await fits()
  assert.equal(await page.inputValue('#time'),'50')
  assert.equal(await page.getAttribute('#time','max'),'97')
  assert.equal(await page.inputValue('#speed'),'0.05')
  assert.equal(await page.getAttribute('#framePolicy','aria-pressed'),'true')
  assert.match(await page.textContent('#summary'),/256 arrivals.\s+Per frame · 6 writes · 15 ms p95 wait/)
  assert.equal(await page.textContent('#modelCounts'),'358 received · 332/565 code points written')
  assert.equal(await page.textContent('#queue'),'26 code points waiting')
  assert.equal(await page.textContent('#oldest'),'Oldest wait 4 ms')
  assert.equal(await page.textContent('#gapWait'),'Text waiting for all 18 ms')
  await checkFirstWrite(page,2,14)
  assert.match(await page.textContent('#gapCounts'),/1 queued at start · 89\sarrived during the gap · 2 at the end/)
  assert.equal(await page.textContent('#count0'),'147')
  assert.equal(await page.textContent('#count1'),'3')
  const recorded = async policy => JSON.parse(await readFile(resolve(__dirname,'../examples/stories/'+policy+'.json'),'utf8'))
  assert.deepEqual(JSON.parse(await download('#json')),await recorded('frame'))
  const receipt = await page.getAttribute('#strokes0','d')
  const cursor = await page.getAttribute('#cursor0','transform')
  await page.click('#backlogTab')
  const position = () => page.locator('#backlog').evaluate(el => el.getBoundingClientRect().top + scrollY)
  const top = await position()
  await page.selectOption('#speed','0.25')
  if (touch) {
    for (const selector of ['#framePolicy','#immediatePolicy','#speed']) {
      const box = await page.locator(selector).boundingBox()
      assert(box.height >= 44 && box.width >= 44)
    }
    await page.locator('#immediatePolicy').tap()
  } else await page.locator('#immediatePolicy').press('Enter')
  await fits()
  assert.equal(await focused(),'immediatePolicy')
  assert.equal(await page.inputValue('#time'),'50')
  assert.equal(await page.getAttribute('#cursor0','transform'),cursor)
  assert.equal(await page.getAttribute('#strokes0','d'),receipt)
  assert.equal(await page.inputValue('#speed'),'0.25')
  assert.equal(await page.getAttribute('#immediatePolicy','aria-pressed'),'true')
  assert(await page.isVisible('#backlog'))
  assert.equal(await position(),top)
  assert(!await page.isVisible('#peak'))
  assert.equal(await page.textContent('#queue'),'0 code points waiting')
  assert.equal(await page.textContent('#count1'),'147')
  assert.equal(await page.textContent('#modelCounts'),'358 received · 358/565 code points written')
  await checkFirstWrite(page,2,2)
  await page.locator('#time').press('Enter')
  assert.match(await page.textContent('#inspection'),/358 code points received, 358 written/)
  assert.deepEqual(JSON.parse(await download('#json')),await recorded('immediate'))
  assert.match(await download('#save'),/Per delta · 256 writes · 0 ms p95 wait/)
  if (width === 1280) {
    // A late PNG from a closed dialog must not replace the new recording.
    await page.click('#poster')
    await page.waitForSelector('#posterPng:enabled')
    await page.evaluate(()=>window.finishBitmap())
    await checkPosterPng(page,'paper',touch)
    await page.click('#posterClose')
  }
  await page.locator('#time').press('End')
  assert.equal(await page.inputValue('#time'),'97')
  // The per-delta policy ended before the common time axis did.
  await checkReport(page,await recorded('immediate'),92,touch)
  await page.click('#framePolicy')
  assert.equal(await page.inputValue('#time'),'97')
  await checkReport(page,await recorded('frame'),97,touch)
  assert.equal(await page.textContent('#modelCounts'),'565 received · 565/565 code points written')
  await page.locator('#run').press('Enter')
  await page.waitForSelector('#experiment')
  assert(!await page.isVisible('#diagnosis'))
  assert.equal(await page.getAttribute('#run','aria-disabled'),'true')
  assert.equal(await focused(),'run')
  await page.keyboard.press('Enter')
  await page.waitForSelector('#paired')
  assert(!await page.isVisible('#modelControls'))
  assert.equal(await focused(),'run')
  assert.equal(await page.getAttribute('#run','aria-disabled'),null)
  await fits()
  assert.equal(await page.textContent('#incoming'),await page.textContent('#written'))
  const data = JSON.parse(await download('#json'))
  assert.equal(data.kind,'receipt-commit')
  assert(data.received.length > data.committed.length)
  assert.equal(data.received.length, Array.from(await page.textContent('#written')).length)
  assert(data.committed.every(([,n]) => n <= 12))
  console.log(width, await page.textContent('#summary'), await page.textContent('#queue'))

  const fixture = {version:1,kind:'receipt-commit',received:[[10,2],[50,4]],committed:[[90,6]]}
  await page.focus('#import1')
  await upload({...fixture,extra:'private'},1)
  await page.waitForFunction(() => document.getElementById('summary').textContent.includes('80 ms'))
  assert.equal(await focused(),'import1')
  assert.equal(await page.inputValue('#import1'),'')
  assert.equal(await page.inputValue('#recording'),'custom')
  assert.equal(await page.textContent('#gapWait'),'Only one DOM write was recorded.')
  await checkFirstWrite(page,10,90)
  assert(!await page.isVisible('#gapStrip'))
  await page.click('#poster')
  const poster = await download('#posterSave')
  assert(!poster.includes('private'))
  assert.match(poster,/6 CODE POINTS/)
  const replay = await download('#posterReplay')
  assert(!replay.includes('private'))
  assert.match(replay,/sp-clock/)
  await page.click('#posterClose')
  await page.click('#backlogTab')
  const queue = page.locator('#backlog')
  assert.match(await queue.getAttribute('aria-label'), /Peak 6 at 50 ms .*Nonempty for 80 ms/)
  await queue.click()
  assert.equal(await page.inputValue('#time'),'45')
  assert.match(await page.textContent('#queue'),/^2 code points waiting/)
  await page.click('#peak')
  assert.equal(await page.inputValue('#time'),'50')
  assert.match(await page.textContent('#queue'),/^6 code points waiting/)
  assert.equal(await page.getAttribute('#time','aria-valuetext'),'50 ms, 6 code points waiting, oldest wait 40 ms, A 2 chunks, B 0 chunks')
  assert.equal(await page.textContent('#inspection'),await page.getAttribute('#time','aria-valuetext'))
  await page.locator('#time').press('ArrowLeft')
  assert.equal(await page.textContent('#inspection'),'')
  assert.equal(await page.inputValue('#time'),'49')
  await page.keyboard.press('Enter')
  assert.equal(await focused(),'time')
  assert.equal(await page.textContent('#inspection'),'49 ms, 2 code points waiting, oldest wait 39 ms, A 1 chunk, B 0 chunks')
  assert.match(await page.locator('#inspection').ariaSnapshot(),/49 ms, 2 code points waiting, oldest wait 39 ms, A 1 chunk, B 0 chunks/)
  assert.match(await page.textContent('#queue'),/^2 code points waiting/)
  assert.equal(await page.getAttribute('#queueCursor','transform'),await page.getAttribute('#cursor0','transform'))
  await page.keyboard.press('Home')
  assert.equal(await page.inputValue('#time'),'0')
  await checkReport(page,fixture,0,touch)
  await paceExports()
  await page.locator('#time').press('End')
  assert.equal(await page.inputValue('#time'),'90')
  await page.locator('#plot1').click()
  assert.equal(await page.inputValue('#time'),'45')
  assert.deepEqual(JSON.parse(await download('#json')),fixture)
  const svg = await download('#save')
  assert.match(svg,/p95 80 ms/)
  assert.match(svg,/DOM backlog .*Nonempty for 80 ms/)
  assert.match(svg,/App receipt → DOM commit · All 6 code points/)
  assert(!svg.includes('queueCursor') && !svg.includes('waitingLinks'))
  assert(!svg.includes('private'))
  assert(await page.evaluate(value => !new DOMParser().parseFromString(value,'image/svg+xml').querySelector('parsererror'),svg))

  await page.locator('input[type=file]').first().setInputFiles({
    name:'bad.json', mimeType:'application/json',
    buffer:Buffer.concat([Buffer.from('{"extra":"'),Buffer.from([0xff]),Buffer.from('","version":1,"events":[[1,1]]}')])
  })
  await page.getByRole('alert').filter({hasText:'Invalid UTF-8.'}).waitFor()
  assert.equal(await page.getAttribute('#import0','aria-describedby'),'fileError0 fileHint')
  assert.equal(await page.textContent('#fileError0'),'Invalid UTF-8.')
  assert.deepEqual(JSON.parse(await download('#json')),fixture)
  await upload({...fixture,committed:[[10,6]]})
  await page.getByText('Cannot commit text before receipt').waitFor()
  assert.deepEqual(JSON.parse(await download('#json')),fixture)
  // Use the native keyboard path. A re-render must not discard the active
  // file picker or send the next Tab back to the start of the document.
  // Register before the focus round trips, so Chromium has enabled chooser
  // interception before Enter triggers the native dialog.
  const chooser = page.waitForEvent('filechooser')
  await page.focus('#json')
  await page.keyboard.press('Tab')
  assert.equal(await focused(),'import0')
  await page.keyboard.press('Enter')
  await (await chooser).setFiles({
    name:'private.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({version:1,events:[[100,1],[100,2],[150,3]]}))
  })
  await page.waitForSelector('#paired',{state:'hidden'})
  assert.equal(await focused(),'import0')
  assert.equal(await page.textContent('#fileError0'),'')
  assert.match(await page.textContent('#title1'),/Prior DOM commit/)
  await page.keyboard.press('Tab')
  assert.equal(await focused(),'jump0')
  await page.keyboard.press('Enter')
  assert.equal(await page.inputValue('#time'),'100')
  assert.equal(await page.getAttribute('#time','aria-valuetext'),'100 ms, A 2 chunks, B 1 chunk')
  assert.equal(await page.textContent('#inspection'),await page.getAttribute('#time','aria-valuetext'))
  assert.equal(await focused(),'jump0')
  await fits()
  assert(!await page.isVisible('#peak'))
  assert(!await page.isVisible('#json'))
  assert(!await page.isVisible('#markdown'))
  assert(!await page.isVisible('#poster'))
  assert(!await queue.isVisible())
  assert(!(await download('#save')).includes('DOM backlog'))
  if (width === 1280) {
    // Simulate a slow file system and an error that mentions a private path.
    await page.evaluate(() => {
      const original = File.prototype.arrayBuffer
      File.prototype.arrayBuffer = async function () {
        File.prototype.arrayBuffer = original
        const data = await original.call(this)
        await new Promise(resolve => { window.finishRead = resolve })
        return data
      }
    })
    await upload(fixture)
    await page.waitForFunction(() => !!window.finishRead)
    await page.selectOption('#recording','server')
    await page.focus('#time')
    await page.evaluate(() => window.finishRead())
    assert.equal(await page.inputValue('#recording'),'server')
    assert.equal(await focused(),'time')
    await page.evaluate(() => {
      const original = File.prototype.arrayBuffer
      File.prototype.arrayBuffer = async function () {
        File.prototype.arrayBuffer = original
        throw Error('secret path')
      }
    })
    await upload(fixture,1)
    await page.getByText('Could not read the selected file.').waitFor()
    assert(!(await page.locator('body').innerText()).includes('secret path'))
    assert.equal(await page.inputValue('#recording'),'server')
    const largest = Array(50000).fill([86400000,10000000])
    await upload({...fixture,received:largest,committed:largest})
    await page.waitForSelector('#paired')
    assert(!await page.isVisible('#peak'))
    assert.match(await page.getAttribute('#flow','aria-label'),/128 of 500,000,000,000 code points/)
    assert.equal(await page.locator('#flow circle').count(),2)
    await page.click('#backlogTab')
    assert.match(await queue.getAttribute('aria-label'), /same millisecond/)
    assert(!await queue.locator('path[d*="NaN"]').count())
    assert.equal(JSON.parse(await download('#json')).committed.length,50000)
    assert.equal(await page.textContent('#gapWait'),'All DOM writes share one timestamp.')
    await checkFirstWrite(page,86400000,86400000)
    assert(!await page.isVisible('#gapStrip'))
    await fits()
  }
  const zero = {version:1,kind:'receipt-commit',received:[[0,1]],committed:[[0,1]]}
  await upload(zero)
  await page.waitForFunction(()=>document.getElementById('time').max==='1')
  assert.equal(await page.inputValue('#time'),'1')
  await checkReport(page,zero,0,touch)
  await page.click('#poster')
  assert(!await page.isVisible('#posterPlay'))
  assert(!await page.isVisible('#posterReplay'))
  assert(await page.isVisible('#posterSave'))
  await page.click('#posterClose')
  await page.selectOption('#recording','http')
  await page.click('#play')
  assert.equal(await page.textContent('#inspection'),'')
  await page.waitForFunction(() => {
    const slider = document.getElementById('time')
    return slider.valueAsNumber > 10 && slider.valueAsNumber < +slider.max
  })
  await page.click('#play')
  assert.match(await page.textContent('#play'),/Resume/)
  await fits()
  assert.deepEqual(errors,[])
  await page.close()
}

async function checkSpeed(browser) {
  const page = await browser.newPage()
  await page.context().setOffline(true)
  const start = new Date('2026-01-01T00:00:00Z')
  await page.clock.install({time:start})
  await page.clock.pauseAt(new Date(+start+10000))
  await page.goto(entry)
  await page.selectOption('#recording','stories')
  await page.locator('#time').press('Home')
  await page.locator('#play').press('Enter')
  await page.clock.fastForward(400)
  assert.equal(await page.inputValue('#time'),'20')
  await page.selectOption('#speed','0.1')
  await page.clock.fastForward(300)
  assert.equal(await page.inputValue('#time'),'50')
  const [report] = await Promise.all([
    page.waitForEvent('download'),page.locator('#markdown').press('Enter')
  ])
  assert.match(await readFile(await report.path(),'utf8'),/Through 50 ms/)
  await page.clock.fastForward(300)
  assert.equal(await page.inputValue('#time'),'50')
  assert.match(await page.textContent('#play'),/Resume/)
  await page.locator('#play').press('Enter')
  await page.locator('#immediatePolicy').press('Enter')
  await page.clock.fastForward(500)
  assert.equal(await page.inputValue('#time'),'50')
  assert.match(await page.textContent('#play'),/Resume/)
  await page.selectOption('#recording','http')
  await page.locator('#play').press('Enter')
  await page.clock.fastForward(300)
  assert.equal(await page.inputValue('#time'),'300')
  await page.close()
}

async function main() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
  try {
    if (!standalone) await checkReplay(browser)
    await checkSpeed(browser)
    for (const width of [1280,390,320]) await check(browser,width)
  } finally {
    await browser.close()
  }
}
main().catch(error => {console.error(error);process.exitCode=1})
