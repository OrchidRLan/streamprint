import {randomUUID} from 'node:crypto'
import {access,constants,link,lstat,open,unlink} from 'node:fs/promises'
import {dirname,sep} from 'node:path'

const conflict = 'Output already exists. Choose a new file.'
const unavailable = 'Cannot access the output directory.'

// Check before making a potentially billable request. lstat also sees a
// dangling symlink. The exclusive link below handles races after this check.
async function checkDestination(file,dir) {
  const existing = await lstat(file).catch(error=>{
    if (error.code!=='ENOENT') throw Error(unavailable)
  })
  if (existing) throw Error(conflict)
  await access(dir,constants.W_OK | constants.X_OK).catch(()=>{throw Error(unavailable)})
}

export async function saveTrace(file,collect) {
  const dir = dirname(file)
  await checkDestination(file,dir)
  const trace = await collect()
  const data = JSON.stringify(trace)+'\n'
  const temp = dir+sep+'.streamprint-'+randomUUID()+'.tmp'
  let published = false
  try {
    const handle = await open(temp,'wx',0o600)
    try {
      await handle.writeFile(data).finally(()=>handle.close())
      // Publishing a completed sibling via a hard link never replaces a
      // name acquired by another process while the response was in flight.
      await link(temp,file)
      published = true
    } finally {
      await unlink(temp)
    }
  } catch (error) {
    if (published) throw Error('Trace saved, but temporary file cleanup failed.')
    if (error.code==='EEXIST') throw Error(conflict)
    throw Error('Cannot save the trace. Use a writable directory that supports hard links.')
  }
}
