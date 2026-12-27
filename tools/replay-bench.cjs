// Optional browser benchmark. No server, external data or model credentials.
const {chromium}=require('playwright')
const {pathToFileURL}=require('node:url')
const {resolve}=require('node:path')
const assert=require('node:assert/strict')

async function run(){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
  try {
    const page=await browser.newPage({viewport:{width:1280,height:900}})
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.goto(pathToFileURL(resolve(__dirname,'../index.html')).href)
    const events=Array.from({length:50000},(_,i)=>[i*2,1+(i%13)])
    const paired=process.argv.includes('--paired')
    const trace=paired
      ? {version:1,kind:'receipt-commit',received:events,committed:events.map(([time,n])=>[time+101,n])}
      : {version:1,events}
    const fixture={name:'benchmark.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(trace))}
    if(paired){
      await page.locator('input[type=file]').first().setInputFiles(fixture)
      await page.waitForSelector('#flow')
      if (process.argv.includes('--backlog')) await page.click('#backlogTab')
    } else for(const i of [0,1]){
      await page.locator('input[type=file]').nth(i).setInputFiles(fixture)
      await page.locator('section').nth(i).getByText(/50000 chunks|50,000 chunks/).first().waitFor()
    }
    const metrics=await page.evaluate(async()=>{
      const slider=document.getElementById('time')
      const work=[], intervals=[]
      const next=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())))
      let previous=await next()
      for(let i=0;i<65;i++){
        const start=performance.now()
        slider.value=Math.round((i%33)/32*slider.max)
        slider.dispatchEvent(new Event('input'))
        const end=performance.now()
        const now=await next()
        if(i>=5){
          work.push(end-start)
          intervals.push(now-previous)
        }
        previous=now
      }
      function stats(values){
        values.sort((a,b)=>a-b)
        const pct=p=>+values[Math.ceil(values.length*p)-1].toFixed(2)
        return {median:pct(.5),p95:pct(.95)}
      }
      return {samples:work.length,handlerMs:stats(work),frameIntervalMs:stats(intervals)}
    })
    assert.deepEqual(errors,[])
    console.log({chromium:browser.version(),paired,eventsPerRow:events.length,...metrics})
  } finally {
    await browser.close()
  }
}
run().catch(error=>{console.error(error);process.exitCode=1})
