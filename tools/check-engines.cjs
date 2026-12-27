// Cross-engine smoke tests for the downloadable HTML and the source viewer.
const assert = require('node:assert/strict')
const {readFile} = require('node:fs/promises')
const {resolve} = require('node:path')
const {pathToFileURL} = require('node:url')
const {webkit,firefox} = require('playwright')
const {checkPosterPng} = require('./check-png.cjs')
const {checkReport} = require('./check-report.cjs')
const {checkStudy} = require('./check-study.cjs')
const {checkClocks} = require('./check-clocks.cjs')
const {checkReplay,checkPosterReplay} = require('./check-replay.cjs')

const standalone = Boolean(process.argv[2])
const entry = pathToFileURL(standalone ? resolve(process.argv[2]) : resolve(__dirname,'../index.html')).href
const example = name => resolve(__dirname,'../examples',name+'.json')

async function check(browser,touch) {
  const name = browser.browserType().name()
  const viewport = touch ? {width:320,height:568} : {width:1280,height:900}
  const page = await browser.newPage({viewport,hasTouch:touch,isMobile:touch && name==='webkit'})
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',msg=>{if (msg.type()==='error') errors.push(msg.text())})
  page.on('request',req=>{
    if (/^https?:/.test(req.url())) errors.push('Unexpected network request')
    if (standalone && req.url().startsWith('file:') && req.url()!==entry)
      errors.push('Unexpected file request')
  })
  // In WebKit, Playwright's offline switch also blocks local file: and
  // blob: reads. Block HTTP(S) before navigation in both engines.
  await page.route(/^https?:/,route=>route.abort())
  if (name!=='webkit') await page.context().setOffline(true)
  const activate = selector=>touch ? page.tap(selector) : page.click(selector)
  const fits = async ()=>assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
  try {
    await page.goto(entry)
    await checkClocks(page,touch)
    await checkStudy(page,touch)
    await page.selectOption('#recording','stories')
    await fits()
    assert.equal(await page.inputValue('#time'),'50')
    assert.equal(await page.textContent('#queue'),'26 code points waiting')
    if (touch) {
      const small = await page.locator('button:visible,select:visible,.upload:visible,#time').evaluateAll(
        controls=>controls.filter(c=>c.offsetHeight<44 || c.offsetWidth<44).map(c=>c.id))
      assert.deepEqual(small,[])
      assert(await page.locator('#speed').evaluate(el=>{
        const r=el.getBoundingClientRect()
        return [-15,15].every(d=>document.elementFromPoint(r.x+r.width/2,r.y+r.height/2+d)===el)
      }))
    }
    await page.selectOption('#speed','0.1')
    await activate('#immediatePolicy')
    assert.equal(await page.inputValue('#speed'),'0.1')
    assert.equal(await page.inputValue('#time'),'50')
    assert.equal(await page.textContent('#queue'),'0 code points waiting')
    const [file] = await Promise.all([page.waitForEvent('download'),activate('#json')])
    assert.deepEqual(JSON.parse(await readFile(await file.path(),'utf8')),
      JSON.parse(await readFile(example('stories/immediate'),'utf8')))
    await activate('#poster')
    const dialog = page.getByRole('dialog',{name:'Timing poster'})
    await dialog.waitFor()
    const fitsDialog = async ()=>assert(await dialog.evaluate(d=>
      d.scrollWidth===d.clientWidth && d.scrollHeight===d.clientHeight))
    await fitsDialog()
    const checkPaper = await checkPosterReplay(page,example('stories/immediate'),touch)
    await checkPosterPng(page,'night',touch)
    if (touch) {
      await page.setViewportSize({width:568,height:320})
      await fitsDialog()
    }
    await activate('#palette label:last-child span')
    await checkPaper()
    await checkPosterPng(page,'paper',touch)
    await activate('#posterClose')
    await dialog.waitFor({state:'hidden'})
    assert.equal(await page.inputValue('#time'),'50')
    if (touch) await page.setViewportSize(viewport)
    await page.locator('#import1').setInputFiles(example('loopback/ui'))
    await page.waitForFunction(()=>document.getElementById('recording').value==='custom')
    await activate('#backlogTab')
    await activate('#peak')
    assert.equal(await page.inputValue('#time'),'1218')
    assert.equal(await page.textContent('#queue'),'24 code points waiting')
    await checkReport(page,JSON.parse(await readFile(example('loopback/ui'),'utf8')),1218,touch)
    await fits()
    assert.deepEqual(errors,[])
    console.log(name,browser.version(),touch?'touch':'desktop','PASS')
  } finally {
    await page.close()
  }
}

async function main() {
  for (const engine of [webkit,firefox]) {
    const browser = await engine.launch()
    try {
      if (!standalone) await checkReplay(browser)
      await check(browser,false)
      await check(browser,true)
    } finally {
      await browser.close()
    }
  }
}
main().catch(error=>{console.error(error);process.exitCode=1})
