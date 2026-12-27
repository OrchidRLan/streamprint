// Explicit, one-time download. Never request a token or load executable
// model code. Existing files are verified in place, never overwritten.
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {directory,files,source,verify} from './model.js'

async function download(file) {
  const [name,size] = file
  const response = await fetch(source+name,{signal:AbortSignal.timeout(60000)})
  if (!response.ok) throw Error('Model download returned HTTP '+response.status)
  const bytes = Buffer.alloc(size)
  let used = 0
  for await (const chunk of response.body) {
    if (used+chunk.length > size) throw Error('Oversize model file')
    bytes.set(chunk,used)
    used += chunk.length
  }
  return verify(bytes.subarray(0,used),file)
}

await mkdir(directory,{recursive:true})
for (const file of files) {
  const url = new URL(file[0],directory)
  try {
    verify(await readFile(url),file)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    await writeFile(url,await download(file),{flag:'wx'})
  }
  console.log('Verified',file[0],file[1],'bytes')
}
