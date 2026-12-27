const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {readFile} = require('node:fs/promises')
const {resolve} = require('node:path')

// Test the downloaded bytes against the CLI, including the last newline.
async function checkReport(page, pair, at, touch) {
  const position = await page.inputValue('#time')
  const expected = execFileSync(process.execPath, [
    resolve(__dirname,'../report.js'),'-','--markdown','--at-ms',String(at)
  ],{input:JSON.stringify(pair),timeout:10000})
  const button = page.getByRole('button',{name:/Save report/})
  assert.equal(await button.getAttribute('aria-describedby'),'reportHint')
  assert.equal(await page.textContent('#reportTime'),'Snapshot at '+at.toLocaleString('en-US')+' ms')
  const [file] = await Promise.all([page.waitForEvent('download'),touch ? button.tap() : button.press('Enter')])
  assert.equal(file.suggestedFilename(),'streamprint-report.md')
  const bytes = await readFile(await file.path())
  assert.deepEqual(bytes,expected)
  assert(!bytes.includes('private'))
  assert.equal(await page.inputValue('#time'),position)
}

module.exports = {checkReport}
