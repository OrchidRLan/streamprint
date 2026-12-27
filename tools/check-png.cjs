const assert = require('node:assert/strict')
const {readFile} = require('node:fs/promises')

async function checkPosterPng(page,palette,touch) {
  const button = page.getByRole('button',{name:'Save PNG poster'})
  await page.waitForSelector('#posterPng:enabled')
  assert.equal(await button.getAttribute('aria-busy'),null)
  const [file] = await Promise.all([page.waitForEvent('download'),touch ? button.tap() : button.press('Enter')])
  assert.equal(file.suggestedFilename(),'streamprint-'+palette+'.png')
  const bytes = await readFile(await file.path())
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[1080,1350])
  // Decode the actual download. Check the ground, the mark at the top
  // and two dots whose locations depend on the displayed recording.
  const colors = await page.evaluate(async encoded=>{
    const data = Uint8Array.from(atob(encoded),s=>s.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([data],{type:'image/png'}))
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap,0,0)
    bitmap.close()
    const pixel = (x,y)=>Array.from(ctx.getImageData(x,y,1,1).data,
      b=>b.toString(16).padStart(2,'0')).join('')
    const dots = Array.from(document.querySelectorAll('#posterPreview circle'))
    const sample = dot=>pixel(540+dot.cx.baseVal.value,657+dot.cy.baseVal.value)
    return [pixel(0,0),pixel(66,45),sample(dots[0]),sample(dots.at(-1))]
  },bytes.toString('base64'))
  assert.deepEqual(colors,palette==='paper'
    ? ['fbf8efff','2445b8ff','2445b8ff','bc3d18ff'] : ['101827ff','deff63ff','deff63ff','ff7048ff'])
}

module.exports = {checkPosterPng}
