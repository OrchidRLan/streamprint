import {performance} from 'node:perf_hooks'
import {pathToFileURL} from 'node:url'

// Read complete protocol events, even across UTF-8 and CRLF boundaries.
export async function capture(body, format, start=performance.now()) {
  const events=[]
  let pending='', data=[], done=false
  function record(raw) {
    if (raw.trim()==='[DONE]') {done=true;return}
    const obj=JSON.parse(raw)
    if (obj.error) throw Error('Upstream reported an error')
    const str=format==='sse' ? obj.choices?.[0]?.delta?.content : obj.message?.content ?? obj.response
    if (typeof str==='string' && str.length) events.push([Math.round(performance.now()-start),Array.from(str).length])
    if (format==='ndjson' && obj.done===true) done=true
  }
  function line(s) {
    if(format==='ndjson') { if(s.trim()) record(s); return }
    if(s.startsWith('data:')) data.push(s.slice(5).trimStart())
    if(!s && data.length) {record(data.join('\n'));data=[]}
  }
  for await (const chunk of body.pipeThrough(new TextDecoderStream('utf-8',{fatal:true}))) {
    pending+=chunk
    const lines=pending.split('\n')
    pending=lines.pop()
    for(const s of lines) {
      line(s.replace(/\r$/,''))
      if(done) break
    }
    if(done) break
    if(pending.length>2097152 || data.length>4096) throw Error('Oversize event')
  }
  if(!done && format==='ndjson' && pending.trim()) line(pending)
  if(!done) throw Error('Stream ended before its completion marker')
  if(!events.length) throw Error('No visible text received')
  return {version:1,events}
}

export async function probe(url, model, prompt) {
  const target=new URL(url)
  const local=['localhost','127.0.0.1','[::1]'].includes(target.hostname)
  if(!local && target.protocol!=='https:') throw Error('Remote endpoints require HTTPS')
  const headers={'Content-Type':'application/json'}
  if(process.env.STREAMPRINT_KEY && !local) headers.Authorization='Bearer '+process.env.STREAMPRINT_KEY
  const start=performance.now()
  const res=await fetch(target,{method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(120000),
    body:JSON.stringify({model,stream:true,messages:[{role:'user',content:prompt}]})})
  if(!res.ok) throw Error('HTTP '+res.status)
  const mime=res.headers.get('content-type')||''
  if(!/event-stream|ndjson/.test(mime)) throw Error('Expected SSE or NDJSON')
  return capture(res.body,mime.includes('event-stream')?'sse':'ndjson',start)
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const [url,model]=process.argv.slice(2)
    if(!url||!model) throw Error('Usage: node probe.js URL MODEL')
    console.log(JSON.stringify(await probe(url,model,process.env.STREAMPRINT_PROMPT||'Describe rain in one paragraph.')))
  } catch(e) {console.error(e instanceof SyntaxError?'Malformed stream data':e.message);process.exitCode=1}
}
