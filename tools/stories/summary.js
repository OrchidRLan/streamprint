// Recompute the results without downloading the model or starting Chromium.
import {readBytes} from '../../read-recording.js'
import {parseTrials,printStudy,summarizeTrials} from './trials.js'
import {renderStudy} from './plot.js'

const [file,option,extra] = process.argv.slice(2)
try {
  if (!file || file.startsWith('--') || ![undefined,'--json','--svg'].includes(option) || extra!==undefined)
    throw Error('Usage: node tools/stories/summary.js FILE [--json | --svg]')
  const trials = parseTrials(await readBytes(file))
  if (option==='--svg') process.stdout.write(renderStudy(trials))
  else if (option==='--json') console.log(JSON.stringify(summarizeTrials(trials)))
  else printStudy(summarizeTrials(trials))
} catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
