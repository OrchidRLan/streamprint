// Regenerate this plate from the two saved server holds. Horizontal
// position represents text order. The two clocks are independent.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {compareStages,stageNames} from '../../../tools/stage-print.js'

const mint = '#deff63', orange = '#ff764e', faint = '#a7b9c9'
function label(x,y,value,size=18,fill=faint,bold=false) {
  const font = bold ? 'Arial,sans-serif' : 'monospace'
  return `<text x="${x}" y="${y}" font-family="${font}" font-weight="${bold?700:400}" font-size="${size}" fill="${fill}">${value}</text>`
}
function dot(x,y,r,color) {
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`
}
function panel(title,offset,separateWrites) {
  const read = name=>JSON.parse(readFileSync(new URL((separateWrites?'./':'../')+name+'.json',import.meta.url)))
  const rows = stageNames.map(mode=>({mode,writer:read(mode+'-writes'),pair:read(mode)}))
  const {burst:{writes,receipts}} = compareStages(rows,{separateWrites})
  const batch = rows[1].writer.events.slice(12,-11)
  const start = batch[0][0], end = batch.at(-1)[0]
  const receipt = rows[1].pair.received[12][0]
  assert.equal(receipts.timestamps,1)
  const marks = []
  let index = 0
  for (const [,count] of batch) {
    const x = 10 + (index+(count-1)/2)*19
    for (let i=0;i<count;i++) {
      const target = 10 + index++ * 19
      marks.push(`<path d="M${x} 264 C${x} 334 ${target} 330 ${target} 400" stroke="url(#ink)" stroke-width="2" fill="none"/>`)
      marks.push(dot(target,400,5,orange))
    }
    marks.push(dot(x,264,count>1?10:5,mint))
  }
  assert.equal(index,25)
  const time = ms=>ms.toLocaleString('en-US')
  const range = start===end ? time(start) : time(start)+'–'+time(end)
  return `<g transform="translate(${offset} 0)">
    ${label(0,147,title,17)}
    ${label(0,200,writes.count+' server write'+(writes.count===1?'':'s'),43,mint,true)}
    ${label(0,231,range+' ms',18)}
    ${marks.join('\n')}
    ${label(0,450,receipts.count+' app receipts',35,orange,true)}
    ${label(0,482,'All at '+time(receipt)+' ms',19)}
  </g>`
}

process.stdout.write(`<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="568" viewBox="0 0 1100 568">
  <title>One browser timestamp. How many writes?</title>
  <desc>For positions 13 to 37, one Chat write and 25 AI SDK writes both produced 25 app receipts at 1,259 milliseconds in their respective recordings. Each clock starts independently.</desc>
  <defs><linearGradient id="ink" x1="0" y1="264" x2="0" y2="400" gradientUnits="userSpaceOnUse">
    <stop stop-color="${mint}"/><stop offset=".52" stop-color="#6ae4c7"/><stop offset="1" stop-color="${orange}"/>
  </linearGradient></defs>
  <rect width="1100" height="568" fill="#101827"/>
  ${label(40,38,'STREAMPRINT / SERVER HOLD',17)}
  ${label(880,38,'POSITIONS 13–37',17)}
  ${label(38,93,'One browser timestamp. How many writes?',46,'#f6f5ef',true)}
  <path d="M40 113H1060 M550 138V483 M40 510H1060" fill="none" stroke="#435361"/>
  ${panel('01   CHAT COMPLETIONS FIXTURE',40,false)}
  ${panel('02   AI SDK UI STREAM',584,true)}
  ${label(40,546,'Read left to right by text position. Each dot marks one call. Clocks start independently.',17)}
</svg>\n`)
