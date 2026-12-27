// Loopback-only CLI checks. The child receives synthetic credentials and text.
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {execFile, execFileSync} from 'node:child_process'
import {promisify} from 'node:util'
import assert from 'node:assert/strict'
import {emitMessages} from './messages-fixture.js'

const run = promisify(execFile)
let requests = 0
const server = createServer(async (req,res) => {
  requests++
  let input = ''
  for await (const chunk of req) input += chunk
  const payload = JSON.parse(input)
  assert.equal(req.headers.authorization, undefined)
  assert.equal(req.headers['x-api-key'], undefined)
  assert.equal(payload.stream,true)
  if (req.url.startsWith('/api/generate') || req.url.startsWith('/api/chat')) {
    const chat = req.url.startsWith('/api/chat')
    if (chat) assert.deepEqual(payload.messages,[{role:'user',content:'PRIVATE_IN'}])
    else assert.equal(payload.prompt, 'PRIVATE_IN')
    res.writeHead(200,{'Content-Type':'Application/X-Ndjson'})
    res.write(chat ? '{"message":{"content":"PRIVATE_OUT"},"done":false}\n'
      : '{"response":"PRIVATE_OUT","done":false}\n')
    res.end(JSON.stringify({done:true,done_reason:req.url.endsWith('?partial') ? 'length' : 'stop'}))
  } else if (req.url.startsWith('/v1/responses')) {
    assert.deepEqual(payload,{model:'mock',stream:true,input:'PRIVATE_IN',store:false})
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    res.write('event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"PRIVATE_OUT"}\n\n')
    res.write('data: {"type":"response.output_text.done","text":"PRIVATE_OUT"}\n\n')
    if (req.url === '/v1/responses?partial') {
      res.end('data: {"type":"response.incomplete","response":{"status":"incomplete","incomplete_details":{"reason":"PRIVATE_REASON"}}}\n\n')
    } else {
      res.end('data: {"type":"response.completed","response":{"status":"completed","output":[{"text":"PRIVATE_OUT"}]}}\n\n')
    }
  } else if (req.url.startsWith('/v1/messages')) {
    assert.equal(req.headers['anthropic-version'],'2026-10-21')
    assert.deepEqual(payload,{model:'mock',stream:true,max_tokens:1024,messages:[{role:'user',content:'PRIVATE_IN'}]})
    await emitMessages(res,[['PRIVATE_OUT']],req.url.endsWith('?partial') ? 'max_tokens' : 'end_turn')
  } else if (req.url === '/malformed') {
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    res.end('data: {"choices": ["PRIVATE_OUT"\r\r')
  } else {
    assert.deepEqual(payload.messages,[{role:'user',content:'PRIVATE_IN'}])
    res.writeHead(200,{'Content-Type':'Text/Event-Stream; Charset=utf-8'})
    const reason = req.url.endsWith('?partial') ? 'length' : req.url.endsWith('?filtered') ? 'content_filter'
      : req.url.endsWith('?unknown') ? 'PRIVATE_REASON' : 'stop'
    const data = 'data: {"object":"chat.completion.chunk","choices":[{"index":1,"delta":{"content":"PRIVATE_OUT"}},{"index":0,"delta":{"content":"蓝🌨"},"finish_reason":null}]}\r\r'+
      'data: '+JSON.stringify({choices:[{index:0,delta:{},finish_reason:reason}]})+'\r\r'+
      'data: {"choices":[],"usage":{"completion_tokens":2}}\r\rdata:[DONE]\r\r'
    for (const b of Buffer.from(data)) res.write(Buffer.of(b))
    res.end()
  }
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const cli = fileURLToPath(new URL('../probe.js', import.meta.url))
const report = fileURLToPath(new URL('../report.js', import.meta.url))
const probe = (path,...flags) => run(process.execPath, [cli, 'http://127.0.0.1:'+server.address().port+path,'mock',...flags],{
  timeout: 10000,
  env: {STREAMPRINT_KEY:'PRIVATE_KEY',STREAMPRINT_MESSAGES_KEY:'PRIVATE_MESSAGES_KEY',STREAMPRINT_PROMPT:'PRIVATE_IN'}
})

async function checkOutput() {
  const dir = await mkdtemp(join(tmpdir(),'streamprint-'))
  try {
    const name = 'PRIVATE name 雨.json'
    const file = join(dir,name)
    const before = requests
    for (const flags of [['--out'],['--out='],['--out',file,'--out',file],
      ['--ot',file],['PRIVATE_EXTRA'],['--help']]) {
      await assert.rejects(probe('/api/chat',...flags),
        {code:1,stdout:'',stderr:'Invalid arguments. Run node probe.js --help.\n'})
    }
    await assert.rejects(probe('/api/chat','--out',join(dir,'PRIVATE_PARENT','a.json')),
      {code:1,stdout:'',stderr:'Cannot access the output directory.\n'})
    assert.equal(requests,before)
    await assert.rejects(probe('/api/chat?partial','--out',file),
      {code:1,stdout:'',stderr:'Ollama output reached the token limit\n'})
    assert.deepEqual(await readdir(dir),[])
    assert.equal(requests,before+1)
    const {stdout,stderr} = await probe('/api/chat','--out='+file)
    assert.equal(stdout,'')
    assert.equal(stderr,'')
    const saved = await readFile(file,'utf8')
    assert(!saved.includes('PRIVATE'))
    const result = execFileSync(process.execPath,[report,file,'--json'],{encoding:'utf8',timeout:10000})
    assert.equal(JSON.parse(result).received.codePoints,11)
    await assert.rejects(probe('/api/chat','--out',file),
      {code:1,stdout:'',stderr:'Output already exists. Choose a new file.\n'})
    assert.equal(requests,before+2)
    assert.deepEqual(await readdir(dir),[name])
    assert.equal(await readFile(file,'utf8'),saved)
    console.log('PASS file capture, existing output and invalid arguments before HTTP')
  } finally {
    await rm(dir,{recursive:true,force:true})
  }
}
try {
  await checkOutput()
  for (const [path,n] of [['/api/generate',11],['/api/chat',11],['/v1/chat/completions',2],['/v1/responses',11],['/v1/messages',11]]) {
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
  for (const endpoint of ['/api/chat','/api/generate']) {
    await assert.rejects(probe(endpoint+'?partial'),
      {stdout:'',stderr:'Ollama output reached the token limit\n',code:1})
  }
  await assert.rejects(probe('/v1/chat/completions?partial'),
    {stdout:'',stderr:'Chat Completions output reached the token limit\n',code:1})
  await assert.rejects(probe('/v1/chat/completions?filtered'),
    {stdout:'',stderr:'Chat Completions output was filtered\n',code:1})
  await assert.rejects(probe('/v1/chat/completions?unknown'),
    {stdout:'',stderr:'Unsupported Chat Completions finish reason\n',code:1})
  await assert.rejects(probe('/v1/responses?partial'),
    {stdout:'',stderr:'Upstream did not complete the response\n',code:1})
  await assert.rejects(probe('/v1/messages?partial'),
    {stdout:'',stderr:'Messages response did not complete normally\n',code:1})
  console.log('PASS malformed and incomplete stream redaction')
} finally {server.close()}
