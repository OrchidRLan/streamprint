// A paired recording goes in, a self-contained SVG comes out.
import {readRecording} from './read-recording.js'
import {renderDial} from './shared/print.js'

const usage = `Usage: node print.js FILE > print.svg
Use - for standard input. Requires a receipt-commit JSON recording.
The output is a 1080 × 1350 SVG, with at most 128 sampled code points.`

const args = process.argv.slice(2)
if (args.length === 1 && args[0] === '--help') {
  console.log(usage)
} else {
  try {
    if (args.length !== 1) throw Error(usage)
    const {pair} = await readRecording(args[0])
    if (!pair) throw Error('Choose a receipt-commit recording with both tracks.')
    process.stdout.write(renderDial(pair))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
