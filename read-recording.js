import {createReadStream} from 'node:fs'
import metrics from './shared/metrics.js'

export async function readBytes(file) {
  const chunks = []
  let size = 0
  try {
    const input = file === '-' ? process.stdin : createReadStream(file)
    for await (const chunk of input) {
      size += chunk.length
      if (size > 4000000) break
      chunks.push(chunk)
    }
  } catch {
    throw Error('Unable to read recording.')
  }
  if (size > 4000000) throw Error('File exceeds 4 MB.')
  return Buffer.concat(chunks)
}

export async function readRecording(file) {
  return metrics.parseRecording(await readBytes(file))
}
