import {createServer} from 'node:http'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {writeFile} from 'node:fs/promises'
import {probe} from './probe.js'

const sleepUntil=async t=>delay(Math.max(0,t-performance.now()))
const server=createServer(async(req,res)=>{
  req.resume()
  const buffered=req.url==='/buffered'
  res.writeHead(200,{'Content-Type':buffered?'application/x-ndjson':'text/event-stream'})
  const start=performance.now()
  for(let i=0;i<120;i++){
    const content='雨'.repeat(1+(i*17%9))
    const at=180+i*24
    await sleepUntil(start+(buffered && i>=36 && i<78 ? 180+78*24 : at))
    if(res.destroyed) return
    res.write(buffered?JSON.stringify({message:{content}})+'\n':'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n')
  }
  res.end(buffered?'{"done":true}\n':'data: [DONE]\n\n')
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
try {
  const base='http://127.0.0.1:'+server.address().port
  const [a,b]=await Promise.all(['/steady','/buffered'].map(path=>probe(base+path,'fixture','demo')))
  if(process.argv.includes('--check')){
    const gaps=t=>Math.max(...t.events.slice(1).map(([ms],i)=>ms-t.events[i][0]))
    const result=[a,b].map(t=>[t.events.length,t.events.reduce((n,e)=>n+e[1],0),gaps(t)])
    console.log(new Date().toISOString(),JSON.stringify(result))
    if(result.some(([n,total])=>n!==120||total!==13*45+1+9+8)||gaps(b)<850) process.exitCode=1
  } else {
    await writeFile('examples/pair.js','window.samples='+JSON.stringify([a,b])+'\n')
  }
} finally {server.close()}
