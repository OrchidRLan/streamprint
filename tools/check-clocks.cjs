const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {readFile} = require('node:fs/promises')
const {resolve} = require('node:path')

async function checkClocks(page,touch) {
  const viewport = page.viewportSize()
  const button = page.getByRole('button',{name:'Compare clocks'})
  const dialog = page.getByRole('dialog',{name:'Compare clocks'})
  const modes = dialog.getByRole('radio')
  const slider = dialog.getByRole('slider',{name:'Code point'})
  const activate = el=>touch ? el.tap() : el.press('Enter')
  const position = await page.inputValue('#time')
  const source = await page.inputValue('#recording')
  const fits = async () => {
    const size = await dialog.evaluate(d=>[d.clientWidth,d.clientHeight,d.scrollWidth,d.scrollHeight])
    assert.deepEqual(size.slice(0,2),size.slice(2))
    const small = await dialog.locator('input:visible,button:visible').evaluateAll(
      els=>els.filter(el=>el.offsetWidth<44 || el.offsetHeight<44).map(el=>el.id||el.value))
    assert.deepEqual(small,[])
  }
  const values = async (point,expected,total=48) => {
    assert.equal(await slider.inputValue(),String(point))
    assert.equal(await page.textContent('#positionLabel'),point+' / '+total)
    assert.deepEqual(await dialog.locator('#stageValues b').allTextContents(),expected)
    const detail = await slider.getAttribute('aria-valuetext')
    assert(detail.startsWith(point+' of '+total+'.'))
    for (const value of expected) assert(detail.includes(value))
    assert.equal(await dialog.locator('#stageFocus circle').count(),3)
    assert(!await dialog.locator('path[d*="NaN"]').count())
  }
  const sizes = async (server,app,dom) => {
    const labels = dialog.locator('#clockFlow text')
    assert.deepEqual((await labels.allTextContents()).slice(0,3),
      [`Server ×${server}`,`App ×${app}`,`DOM ×${dom}`])
    const detail = `Batch sizes in code points. Server ${server}, app ${app}, DOM ${dom}.`
    assert((await slider.getAttribute('aria-valuetext')).endsWith(detail))
    assert((await page.getAttribute('#clockFlow','aria-label')).endsWith(detail))
    // Keep the longest label clear of the first mark at every width.
    const gap = await labels.evaluateAll(els=>{
      const start = els[3].getBoundingClientRect().left
      return start-Math.max(...els.slice(0,3).map(el=>el.getBoundingClientRect().right))
    })
    assert(gap>=4,`Overlapping clock labels (${gap}px)`)
  }
  const checkSvg = async expected => {
    const [download] = await Promise.all([page.waitForEvent('download'),activate(page.locator('#saveAlignment'))])
    assert.equal(download.suggestedFilename(),'streamprint-alignment.svg')
    assert.deepEqual(await readFile(await download.path()),expected)
  }
  const saved = async (name,n) => {
    const root = resolve(__dirname,'..')
    await checkSvg(execFileSync(process.execPath,[resolve(root,'align.js'),
      resolve(root,'examples/stages/'+name+'-writes.json'),resolve(root,'examples/stages/'+name+'.json'),
      '--svg','--point',String(n)],{timeout:10000}))
  }
  await activate(button)
  await dialog.waitFor()
  assert.equal(await page.evaluate(()=>document.activeElement.id),'clocksClose')
  await fits()
  assert.equal(await modes.count(),6)
  assert(await modes.nth(2).isChecked())
  await values(13,['410 ms','1,212 ms','+802 ms','0 ms'])
  await sizes(1,1,1)
  const appX = () => page.locator('#stageFocus circle').nth(1).getAttribute('cx')
  const firstX = await appX()
  await saved('reader',13)
  await activate(page.locator('#nextPoint'))
  await values(14,['443 ms','1,212 ms','+769 ms','0 ms'])
  assert.equal(await appX(),firstX)
  await slider.press('ArrowLeft')
  await values(13,['410 ms','1,212 ms','+802 ms','0 ms'])
  await modes.nth(1).check()
  await sizes(25,1,1)
  await modes.nth(2).check()
  if (touch) await modes.nth(3).tap()
  else await modes.nth(2).press('ArrowRight')
  assert(await modes.nth(3).isChecked())
  await values(13,['408 ms','409 ms','+1 ms','814 ms'])
  await sizes(1,1,25)
  await saved('ui',13)
  await slider.press('End')
  assert(await page.isDisabled('#nextPoint'))
  await page.press('#nextPoint','Enter')
  assert.equal(await slider.inputValue(),'48')
  await slider.press('Home')
  assert(await page.isDisabled('#prevPoint'))
  await page.press('#prevPoint','Enter')
  await values(1,['0 ms','0 ms','0 ms','0 ms'])
  if (touch) {
    await page.setViewportSize({width:568,height:320})
    await fits()
  }
  await modes.nth(0).check()
  await slider.press('ArrowRight')
  await saved('steady',2)
  await modes.nth(1).check()
  await saved('server',2)
  const path = name => resolve(__dirname,'../examples/stories/aligned',name)
  const frame = dialog.getByRole('radio',{name:'CPU frame'})
  const delta = dialog.getByRole('radio',{name:'CPU delta'})
  const serverAndApp = () => dialog.locator('#stageFocus circle').evaluateAll(
    dots=>dots.slice(0,2).map(dot=>dot.getAttribute('cx')))
  await frame.check()
  await fits()
  await values(312,['44 ms','43 ms','-1 ms','18 ms'],565)
  await sizes(2,2,87)
  assert.match(await page.getAttribute('#clockFlow','aria-label'),/128 sampled positions/)
  const common = await serverAndApp()
  await checkSvg(await readFile(path('shift.svg')))
  if (touch) await delta.tap()
  else await frame.press('ArrowRight')
  assert(await delta.isChecked())
  await values(312,['44 ms','43 ms','-1 ms','0 ms'],565)
  await sizes(2,2,2)
  assert.deepEqual(await serverAndApp(),common)
  await checkSvg(execFileSync(process.execPath,[resolve(__dirname,'../align.js'),
    path('server-writes.json'),path('immediate.json'),'--svg','--point','312'],{timeout:10000}))
  await slider.press('ArrowLeft')
  await frame.check()
  await values(311,['43 ms','43 ms','0 ms','0 ms'],565)
  await sizes(2,2,100)
  assert.equal(await appX(),common[1])
  if (touch) await page.setViewportSize(viewport)
  await fits()
  await modes.nth(1).check()
  assert.equal(await slider.inputValue(),'2')
  await delta.check()
  await values(311,['43 ms','43 ms','0 ms','0 ms'],565)
  await modes.nth(1).check()
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  await page.waitForFunction(()=>document.activeElement.id==='compare')
  assert.equal(await page.inputValue('#time'),position)
  assert.equal(await page.inputValue('#recording'),source)
  await activate(button)
  await dialog.waitFor()
  assert(await modes.nth(1).isChecked())
  assert.equal(await slider.inputValue(),'2')
  const files = page.getByLabel('Open 2 files')
  const sample = [path('frame.json'),path('server-writes.json')]
  const load = async list => {
    await files.setInputFiles(list)
    assert.equal(await files.inputValue(),'')
  }
  await load(touch ? sample.toReversed() : sample)
  await page.waitForSelector('#clockDemos')
  await fits()
  assert.equal(await page.textContent('#stageStory'),'256 server writes · 256 receipts · 7 DOM writes')
  await values(312,['44 ms','43 ms','-1 ms','18 ms'],565)
  await sizes(2,2,87)
  await checkSvg(await readFile(path('shift.svg')))
  await activate(page.locator('#prevPoint'))
  await values(311,['43 ms','43 ms','0 ms','0 ms'],565)
  if (touch) {
    await page.setViewportSize({width:568,height:320})
    await fits()
    await page.setViewportSize(viewport)
  }
  const file = data => ({name:'private-test.json',mimeType:'application/json',
    buffer:Buffer.isBuffer(data)?data:Buffer.from(JSON.stringify(data))})
  const server = events=>file({version:1,events})
  const browser = (received,committed=received)=>file({version:1,kind:'receipt-commit',received,committed})
  const one = [[0,1]]
  const invalid = async (list,reason) => {
    await load(list)
    await dialog.getByRole('alert').filter({hasText:reason}).waitFor()
    assert(!(await dialog.innerText()).includes('private-test'))
    await values(311,['43 ms','43 ms','0 ms','0 ms'],565)
  }
  await invalid([server(one)],'Select one')
  await invalid([server(one),server(one)],'Select one')
  await invalid([server(one),browser([[0,2]])],'totals differ')
  await invalid([file(Buffer.from('private-test:')),browser(one)],'Invalid recording')
  if (!touch) {
    await invalid([file(Buffer.alloc(4000001)),browser(one)],'4 MB')
    await page.evaluate(()=>{
      const read = File.prototype.arrayBuffer
      File.prototype.arrayBuffer = async function() {
        File.prototype.arrayBuffer = read
        throw Error('private-test/path')
      }
    })
    await invalid([server(one),browser(one)],'Could not read')
  }
  await load([server(one),browser(one)])
  await page.waitForFunction(()=>document.getElementById('clockPoint').max==='1')
  await values(1,['0 ms','0 ms','0 ms','0 ms'],1)
  await fits()
  assert(await page.isDisabled('#nextPoint'))
  if (!touch) {
    const first = Array(50000).fill([0,10000000])
    const last = first.slice()
    last[49999] = [86400000,10000000]
    await load([server(last),browser(first,last)])
    await page.waitForFunction(()=>document.getElementById('clockPoint').max==='500000000000')
    await values(499990000001,['86,400,000 ms','0 ms','-86,400,000 ms','86,400,000 ms'],500000000000)
    await sizes(10000000,10000000,10000000)
    await slider.press('ArrowLeft')
    await values(499990000000,['0 ms','0 ms','0 ms','0 ms'],500000000000)
    assert((await page.locator('#clockFlow').innerHTML()).length<30000)
    await fits()
  }
  const delayRead = () => page.evaluate(()=>{
    delete window.resumeClockRead
    const read = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = async function() {
      File.prototype.arrayBuffer = read
      const data = await read.call(this)
      await new Promise(resolve=>{ window.resumeClockRead = resolve })
      return data
    }
  })
  await delayRead()
  await load(sample)
  await page.waitForFunction(()=>!!window.resumeClockRead)
  // Reopen before the queued close event. A previous session's delayed
  // file must not replace the current recording, even for one frame.
  const prior = await slider.inputValue()
  await page.evaluate(async ()=>{
    document.getElementById('clocks').close()
    document.getElementById('compare').click()
    window.resumeClockRead()
    await new Promise(requestAnimationFrame)
  })
  assert.equal(await slider.inputValue(),prior)
  await delayRead()
  await load(sample)
  await page.waitForFunction(()=>!!window.resumeClockRead)
  await activate(page.locator('#clockDemos'))
  await page.evaluate(()=>window.resumeClockRead())
  assert(await modes.nth(1).isChecked())
  assert.equal(await slider.inputValue(),'2')
  assert.equal(await page.textContent('#clockError'),'')
  await activate(page.locator('#clocksClose'))
  await dialog.waitFor({state:'hidden'})
}
module.exports = {checkClocks}
