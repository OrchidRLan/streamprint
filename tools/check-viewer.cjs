// Run with Playwright and Chromium installed. The viewer loads from file://.
const assert = require('node:assert/strict')
const {readFile} = require('node:fs/promises')
const {pathToFileURL} = require('node:url')
const {resolve} = require('node:path')
const {chromium} = require('playwright')
const standalone = Boolean(process.argv[2])
const entry = pathToFileURL(standalone ? resolve(process.argv[2]) : resolve(__dirname, '../index.html')).href

async function check(browser, width) {
  const page = await browser.newPage({viewport:{width, height:900}})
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
    assert.match(await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'), /default-src 'none'/)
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
  await fits()
  for (const mode of ['steady','server','ui']) {
    await page.selectOption('#recording',mode)
    await fits()
    const example = await readFile(resolve(__dirname,'../examples/loopback/'+mode+'.json'),'utf8')
    assert.deepEqual(JSON.parse(await download('#json')),JSON.parse(example))
    assert.match(await page.getAttribute('#flow','aria-label'), /All 48 code points/)
    assert(!await page.isVisible('#backlog'))
    assert(await page.isVisible('#flow'))
    await page.locator('#flow').click()
    const waiting = await page.textContent('#queue')
    if (mode === 'ui') {
      assert.match(waiting,/^1[12] code points/)
      assert(await page.getAttribute('#waitingLinks','d'))
    } else if (mode === 'server') {
      assert.equal(waiting,'0 code points waiting')
      assert.equal(await page.getAttribute('#waitingLinks','d'),'')
    }
    await page.click('#backlogTab')
    assert.equal(await page.getAttribute('#backlogTab','aria-pressed'),'true')
    assert(!await page.isVisible('#flow'))
    assert(await page.isVisible('#backlog'))
    assert.equal(await page.textContent('#queue'), waiting)
    await page.click('#flowTab')
    assert(!await page.isVisible('#backlog'))
    assert.equal(await page.textContent('#queue'), waiting)
  }
  await page.click('#run')
  await page.waitForSelector('#experiment')
  await page.waitForSelector('#paired')
  await fits()
  assert.equal(await page.textContent('#incoming'),await page.textContent('#written'))
  const data = JSON.parse(await download('#json'))
  assert.equal(data.kind,'receipt-commit')
  assert(data.received.length > data.committed.length)
  assert.equal(data.received.length, Array.from(await page.textContent('#written')).length)
  assert(data.committed.every(([,n]) => n <= 12))
  console.log(width, await page.textContent('#summary'), await page.textContent('#queue'))

  const fixture = {version:1,kind:'receipt-commit',received:[[10,2],[50,4]],committed:[[90,6]]}
  await upload({...fixture,extra:'private'},1)
  await page.waitForFunction(() => document.getElementById('summary').textContent.includes('80 ms'))
  assert.equal(await page.inputValue('#recording'),'custom')
  await page.click('#backlogTab')
  const queue = page.locator('#backlog')
  assert.match(await queue.getAttribute('aria-label'), /Peak 6 at 50 ms .*Nonempty for 80 ms/)
  await queue.click()
  assert.equal(await page.inputValue('#time'),'45')
  assert.match(await page.textContent('#queue'),/^2 code points waiting/)
  await page.click('#peak')
  assert.equal(await page.inputValue('#time'),'50')
  assert.match(await page.textContent('#queue'),/^6 code points waiting/)
  assert.equal(await page.getAttribute('#time','aria-valuetext'),'50 ms, 6 code points waiting')
  await page.locator('#time').press('ArrowLeft')
  assert.equal(await page.inputValue('#time'),'49')
  assert.match(await page.textContent('#queue'),/^2 code points waiting/)
  assert.equal(await page.getAttribute('#queueCursor','transform'),await page.getAttribute('#cursor0','transform'))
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
  await page.getByText('Invalid UTF-8.').waitFor()
  assert.deepEqual(JSON.parse(await download('#json')),fixture)
  await upload({...fixture,committed:[[10,6]]})
  await page.getByText('Cannot commit text before receipt').waitFor()
  assert.deepEqual(JSON.parse(await download('#json')),fixture)
  await upload({version:1,events:[[100,1],[100,2],[150,3]]})
  await page.waitForSelector('#paired',{state:'hidden'})
  assert(!await page.isVisible('#peak'))
  assert(!await page.isVisible('#json'))
  assert(!await queue.isVisible())
  assert(!(await download('#save')).includes('DOM backlog'))
  if (width === 1280) {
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
  }
  await page.selectOption('#recording','http')
  await page.click('#play')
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

async function main() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
  try {
    for (const width of [1280,390,320]) await check(browser,width)
  } finally {
    await browser.close()
  }
}
main().catch(error => {console.error(error);process.exitCode=1})
