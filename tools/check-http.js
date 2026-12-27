// Loopback-only CLI checks. The child receives synthetic credentials and text.
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'
import {execFile, execFileSync} from 'node:child_process'
import {promisify} from 'node:util'
import assert from 'node:assert/strict'

const run = promisify(execFile)
const server = createServer(async (req,res) => {
  let input = ''
  for await (const chunk of req) input += chunk
  const payload = JSON.parse(input)
  assert.equal(req.headers.authorization, undefined)
  assert.equal(payload.stream,true)
  if (req.url === '/api/generate') {
    assert.equal(payload.prompt, 'PRIVATE_IN')
    res.writeHead(200,{'Content-Type':'Application/X-Ndjson'})
    res.end('{"response":"PRIVATE_OUT","done":true}')
  } else if (req.url === '/malformed') {
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    res.end('data: {"choices": ["PRIVATE_OUT"\r\r')
  } else {
    assert.deepEqual(payload.messages,[{role:'user',content:'PRIVATE_IN'}])
    res.writeHead(200,{'Content-Type':'Text/Event-Stream; Charset=utf-8'})
    const data = 'data: {"choices":[{"index":1,"delta":{"content":"PRIVATE_OUT"}},{"index":0,"delta":{"content":"蓝🌨"}}]}\r\rdata:[DONE]\r\r'
    for (const b of Buffer.from(data)) res.write(Buffer.of(b))
    res.end()
  }
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const cli = fileURLToPath(new URL('../probe.js', import.meta.url))
const report = fileURLToPath(new URL('../report.js', import.meta.url))
const probe = path => run(process.execPath, [cli, 'http://127.0.0.1:'+server.address().port+path,'mock'],{
  timeout: 10000,
  env: {STREAMPRINT_KEY:'PRIVATE_KEY',STREAMPRINT_PROMPT:'PRIVATE_IN'}
})
try {
  for (const [path,n] of [['/api/generate',11],['/v1/chat/completions',2]]) {
    const {stdout,stderr} = await probe(path)
    assert.equal(stderr,'')
    assert(!stdout.includes('PRIVATE'))
    assert.deepEqual(JSON.parse(stdout).events.map(e => e[1]),[n])
    const summary = execFileSync(process.execPath, [report, '-', '--json'], {
      input:stdout, encoding:'utf8', timeout:10000
    })
    assert(!summary.includes('PRIVATE'))
    const {received} = JSON.parse(summary)
    assert.equal(received.codePoints,n)
    assert.equal(received.chunks,1)
    assert.equal(received.maxGapMs,null)
    console.log(path,'probe → report PASS')
  }
  await assert.rejects(probe('/malformed'),{stdout:'',stderr:'Malformed stream data\n',code:1})
  console.log('PASS malformed stream redaction')
} finally {server.close()}
