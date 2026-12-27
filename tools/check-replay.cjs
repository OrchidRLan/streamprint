// Sample the published SVGs on their own CSS clocks. No wall-clock sleeps.
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {readFile} = require('node:fs/promises')
const {resolve} = require('node:path')
const {pathToFileURL} = require('node:url')

async function checkReplay(browser) {
  const page = await browser.newPage()
  const requests = []
  page.on('request',req=>{ if (/^https?:/.test(req.url())) requests.push(req.url()) })
  await page.route(/^https?:/,route=>route.abort())
  try {
    for (const [file,half,finish] of [
      ['ui',[24,12,12],[48,24,0]],
      ['server',[12,12,0],[24,24,0]],
      ['cpu',[43,3,4],[79,6,0]]
    ]) {
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.goto(pathToFileURL(resolve(__dirname,'../examples/prints/'+file+'-replay.svg')).href)
      const state = time => page.evaluate(time=>{
        if (time !== null) {
          for (const a of window.replay) a.currentTime = time
        }
        // Several positions can share one timestamp and hence one dot.
        const visible = [...document.querySelectorAll('circle')].filter(c=>+getComputedStyle(c).opacity===1)
        const outer = visible.filter(c=>Math.hypot(c.cx.baseVal.value,c.cy.baseVal.value)>200)
        const moving = [...document.querySelectorAll('.sp-draw')].filter(path=>{
          const remaining = parseFloat(getComputedStyle(path).strokeDashoffset)
          return remaining > 0 && remaining < 1
        })
        const hand = getComputedStyle(document.querySelector('.sp-hand'))
        return {dotsAndLines:[outer.length,visible.length-outer.length,moving.length],hand:+hand.opacity}
      },time)
      const final = {dotsAndLines:finish,hand:0}
      assert.equal(await page.evaluate(()=>document.getAnimations().length),0)
      assert.deepEqual(await state(null),final)
      await page.emulateMedia({reducedMotion:'no-preference'})
      await page.evaluate(()=>{
        window.replay = document.getAnimations()
        for (const a of window.replay) a.pause()
      })
      assert.deepEqual(await state(2000),{dotsAndLines:half,hand:1})
      if (file === 'ui') {
        // 24 delayed arrivals converge on one write at 1,252 ms.
        assert.deepEqual(await state(4000*1251/1623),{dotsAndLines:[36,12,24],hand:1})
        assert.deepEqual(await state(4000*1253/1623),{dotsAndLines:[37,13,0],hand:1})
      }
      assert.deepEqual(await state(4100),final)
    }
    assert.deepEqual(requests,[])
    console.log(browser.browserType().name(),'SVG replay and reduced motion PASS')
  } finally {
    await page.close()
  }
}
async function checkPosterReplay(page,source,touch) {
  const play = page.locator('#posterPlay')
  const save = page.getByRole('button',{name:'Save replay SVG poster'})
  const hand = page.locator('#posterPreview .sp-hand')
  const activate = button=>touch ? button.tap() : button.press('Enter')
  const start = async ()=>{
    await activate(play)
    await hand.waitFor()
    assert.match(await play.innerText(),/Stop/)
    if (!touch) assert(await play.evaluate(b=>b===document.activeElement))
  }
  const still = async ()=>{
    await hand.waitFor({state:'detached'})
    assert.match(await play.innerText(),/Play 4 s/)
  }
  const exported = async light=>{
    const expected = execFileSync(process.execPath,[resolve(__dirname,'../print.js'),source,
      '--replay',...(light?['--paper']:[])],{timeout:10000})
    const [file] = await Promise.all([page.waitForEvent('download'),activate(save)])
    assert.equal(file.suggestedFilename(),'streamprint-'+(light?'paper':'night')+'-replay.svg')
    assert.deepEqual(await readFile(await file.path()),expected)
  }
  const time = await page.inputValue('#time')
  await still()
  await start()
  await exported(false)
  await activate(play)
  await still()
  // Finishing the sweep restores the still and leaves the button usable.
  await start()
  await hand.evaluate(el=>el.getAnimations()[0].finish())
  await still()
  await start()
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.locator('#posterPlay[aria-disabled=true]').waitFor()
  assert.equal(await hand.count(),0)
  assert.equal(await play.innerText(),'Motion off')
  assert(await save.isEnabled())
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.locator('#posterPlay[aria-disabled=false]').waitFor()
  await still()
  assert.equal(await page.inputValue('#time'),time)
  // The caller will switch palettes mid-preview and check static exports.
  await start()
  return async ()=>{
    await still()
    await exported(true)
  }
}
module.exports = {checkReplay,checkPosterReplay}
