import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdir,mkdtemp,readFile,readdir,readlink,rename,rm,stat,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {saveTrace} from '../save-trace.js'
import {readRecording} from '../read-recording.js'

const example = {version:1,events:[[2,3],[8,4]]}
const conflict = {message:'Output already exists. Choose a new file.'}
async function sandbox(t) {
  const dir = await mkdtemp(join(tmpdir(),'streamprint-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return {dir,file:join(dir,'private-🌧 file.json')}
}

test('a completed trace appears as one new private file and remains usable by report.js',async t=>{
  const {dir,file} = await sandbox(t)
  await saveTrace(file,async()=>{
    assert.deepEqual(await readdir(dir),[])
    return example
  })
  assert.deepEqual(await readdir(dir),['private-🌧 file.json'])
  assert.equal(await readFile(file,'utf8'),JSON.stringify(example)+'\n')
  assert.equal((await readRecording(file)).trace.total,7)
  const info = await stat(file)
  if (process.platform!=='win32') assert.equal(info.mode & 0o077,0)
  assert.equal(info.nlink,1)
})

test('existing regular files, directories and missing parents fail before collecting anything',async t=>{
  const {dir,file} = await sandbox(t)
  const folder = join(dir,'private-folder')
  await mkdir(folder)
  await writeFile(file,'previous contents')
  let calls = 0
  const collect = async()=>{ calls++; return example }
  await assert.rejects(saveTrace(file,collect),conflict)
  await assert.rejects(saveTrace(folder,collect),conflict)
  for (const parent of [join(folder,'missing'),file]) {
    await assert.rejects(saveTrace(join(parent,'private-output'),collect),
      {message:'Cannot access the output directory.'})
  }
  assert.equal(calls,0)
  assert.equal(await readFile(file,'utf8'),'previous contents')
  assert.deepEqual(await readdir(folder),[])
})

test('a dangling output symlink and a link to an existing file both block a request',
  {skip:process.platform==='win32'},async t=>{
    const {dir,file} = await sandbox(t)
    const target = join(dir,'private-link-target')
    await symlink(target,file)
    let calls = 0
    const collect = async()=>{ calls++; return example }
    await assert.rejects(saveTrace(file,collect),conflict)
    assert.equal(await readlink(file),target)
    await writeFile(target,'existing data')
    await assert.rejects(saveTrace(file,collect),conflict)
    assert.equal(calls,0)
    assert.equal(await readFile(target,'utf8'),'existing data')
  })

test('a capture failure leaves neither a placeholder nor staging data',async t=>{
  const {dir,file} = await sandbox(t)
  await assert.rejects(saveTrace(file,async()=>{
    throw Error('Stream ended before its completion marker')
  }),/completion marker/)
  assert.deepEqual(await readdir(dir),[])
})

test('a path created during capture survives without modification or staging debris',async t=>{
  const {dir,file} = await sandbox(t)
  await assert.rejects(saveTrace(file,async()=>{
    await writeFile(file,'another writer')
    return example
  }),conflict)
  assert.equal(await readFile(file,'utf8'),'another writer')
  assert.deepEqual(await readdir(dir),['private-🌧 file.json'])
})

test('filesystem errors after capture never echo the chosen path',async t=>{
  const {dir} = await sandbox(t)
  const folder = join(dir,'private-output')
  await mkdir(folder)
  await assert.rejects(saveTrace(join(folder,'private.json'),async()=>{
    await rename(folder,join(dir,'moved'))
    return example
  }),error=>error.message.startsWith('Cannot save the trace') && !error.message.includes('private'))
  assert.deepEqual(await readdir(join(dir,'moved')),[])
})

test('two simultaneous captures publish exactly one whole response',async t=>{
  const {dir,file} = await sandbox(t)
  const recordings = [example,{version:1,events:Array.from({length:50000},(_,i)=>[i,2])}]
  let ready = 0, start
  const barrier = new Promise(resolve=>{start=resolve})
  const results = await Promise.allSettled(recordings.map(trace=>saveTrace(file,async()=>{
    if (++ready===2) start()
    await barrier
    return trace
  })))
  assert.equal(ready,2)
  const winner = results.findIndex(r=>r.status==='fulfilled')
  assert(winner>=0)
  assert.equal(results[1-winner].reason.message,conflict.message)
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),recordings[winner])
  assert.deepEqual(await readdir(dir),['private-🌧 file.json'])
})

test('probe help and invalid flags never include private argument values',()=>{
  const cli = fileURLToPath(new URL('../probe.js',import.meta.url))
  const run = args => spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:5000})
  const help = run(['--help'])
  assert.equal(help.status,0)
  assert.match(help.stdout,/--out FILE/)
  assert.equal(help.stderr,'')
  for (const args of [[],['--out'],['--out',''],['--out=-'],['--out','private-folder/'],
    ['--out','private','--out=second'],['--unknown=private'],['private-extra'],['--help']]) {
    const result = run(args.length ? ['private-url','private-model',...args] : args)
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.equal(result.stderr,'Invalid arguments. Run node probe.js --help.\n')
  }
})
