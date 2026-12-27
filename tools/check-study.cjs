const assert = require('node:assert/strict')
const {readFile} = require('node:fs/promises')
const {resolve} = require('node:path')
const {checkReport} = require('./check-report.cjs')

async function checkStudy(page,touch) {
  const rows = (await readFile(resolve(__dirname,'../examples/stories/trials.ndjson'),'utf8'))
    .trim().split('\n').map(line=>JSON.parse(line))
  const trials = page.getByRole('radiogroup',{name:/Per-frame queues/}).getByRole('radio')
  const activate = target=>touch ? target.tap() : target.click()
  const plotTop = ()=>page.locator('#backlog').evaluate(el=>el.getBoundingClientRect().y+scrollY)
  const peakY = ()=>page.locator('#backlog > circle').evaluate(el=>+el.getAttribute('cy'))
  const download = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'),activate(page.locator('#json'))])
    return JSON.parse(await readFile(await file.path(),'utf8'))
  }
  await page.selectOption('#recording','trials')
  assert.equal(await trials.count(),12)
  assert(await trials.first().isChecked())
  assert(await trials.evaluateAll(elements=>elements.every(el=>el.offsetWidth>=44 && el.offsetHeight>=44)))
  assert.equal(await page.getAttribute('#time','max'),'98')
  assert.equal(await page.inputValue('#time'),'14')
  assert.equal(await page.textContent('#queue'),'0 code points waiting')
  assert.match(await page.textContent('#modelCounts'),/118 received · 118\/565/)
  assert.match(await page.textContent('#trialPeak'),/Trial 1 · 0 queued at 14 ms · peak 116/)
  const top = await plotTop()
  assert((await peakY())>30)
  const cursor = await page.getAttribute('#cursor0','transform')
  await page.selectOption('#speed','0.1')
  if (touch) await activate(trials.nth(4))
  else {
    await trials.nth(3).focus()
    await page.keyboard.press('ArrowRight')
    assert(await trials.nth(4).evaluate(el=>document.activeElement===el))
  }
  assert(await trials.nth(4).isChecked())
  assert.equal(await page.inputValue('#time'),'14')
  assert.equal(await page.inputValue('#speed'),'0.1')
  assert.equal(await page.getAttribute('#cursor0','transform'),cursor)
  assert.equal(await page.textContent('#queue'),'198 code points waiting')
  assert.match(await page.textContent('#trialPeak'),/Trial 5 · 198 queued at 14 ms · peak 198/)
  assert.equal(await peakY(),10)
  assert(Math.abs(await plotTop()-top)<1)
  assert.deepEqual(await download(),rows[9])
  await activate(page.locator('#immediatePolicy'))
  assert.equal(await page.inputValue('#time'),'14')
  assert.equal(await page.textContent('#queue'),'0 code points waiting')
  assert.match(await page.textContent('#trialPeak'),/198 queued at 14 ms/)
  assert.deepEqual(await download(),rows[8])
  await page.locator('#time').press('End')
  await checkReport(page,rows[8],61,touch)
  await activate(trials.nth(2))
  assert.equal(await page.inputValue('#time'),'98')
  assert.deepEqual(await download(),rows[4])
  assert(await page.isVisible('#peak')) // A single delayed immediate write.
  await activate(page.locator('#framePolicy'))
  await activate(trials.last())
  assert.equal(await page.inputValue('#time'),'98')
  assert.deepEqual(await download(),rows[23])
  assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
  if (page.viewportSize().width===1280 && page.context().browser().browserType().name()==='chromium') {
    // A changing digit count must not push the active plot down mid-replay.
    const viewport = page.viewportSize()
    for (const width of [520,540,701,720]) {
      await page.setViewportSize({width,height:900})
      const shift = await page.evaluate(()=>{
        const time = document.getElementById('time')
        const offsets = [0,14,61,98].map(t=>{
          time.value=t
          time.dispatchEvent(new Event('input'))
          return document.getElementById('backlog').getBoundingClientRect().top+scrollY
        })
        return Math.max(...offsets)-Math.min(...offsets)
      })
      assert(shift<1,'Plot shifted at '+width+'px')
    }
    await page.setViewportSize(viewport)
  }
  await page.selectOption('#recording','stories')
  assert(!await page.isVisible('#trialPanel'))
  assert.equal(await page.getAttribute('#time','max'),'97')
}

module.exports = {checkStudy}
