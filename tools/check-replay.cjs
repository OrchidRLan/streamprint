// Sample the published SVGs on their own CSS clocks. No wall-clock sleeps.
const assert = require('node:assert/strict')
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
module.exports = {checkReplay}
