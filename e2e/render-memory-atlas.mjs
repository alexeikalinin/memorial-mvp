// From e2e/ run node render-memory-atlas.mjs after changing the canvas sequence.
// Render only the first two seconds. The flight uses the live header coordinates.
import {chromium} from 'playwright'
import {readFile,writeFile} from 'node:fs/promises'

const landing = new URL('../frontend/landing/',import.meta.url)
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const source = await readFile(new URL('memory-opening.js',landing),'utf8')
  const sprite = await readFile(new URL('images/memory-intro.webp',landing))
  await page.setContent('<body></body>')
  const engine = source.slice(source.indexOf('const cinema ='), source.indexOf('  const clamp = (n)'))
  if(!engine.endsWith('})();\n'))throw Error('Check the renderer boundary')
  await page.addScriptTag({content:'const ctx=document.createElement("canvas").getContext("2d");'+engine.replace('/images/memory-intro.webp','data:image/webp;base64,'+sprite.toString('base64'))+'window.sequence=cinema;window.sheet=ctx'})
  const data=await page.evaluate(async()=>{
    const ctx=window.sheet
    const sequence=window.sequence
    await sequence.sprite.decode()
    sequence.prepare()
    ctx.canvas.width=512*6
    ctx.canvas.height=240*8
    for(let frame=0;frame<48;frame++){
      const x=(frame%6)*512,y=Math.floor(frame/6)*240
      ctx.save()
      ctx.beginPath()
      ctx.rect(x+1,y+1,510,238)
      ctx.clip()
      ctx.translate(x+256,y+120)
      const k=460/(2088*.187)
      ctx.scale(k,k)
      ctx.translate(-215,-450)
      sequence.render(2.67*frame/47)
      ctx.restore()
    }
    // Preserve the small sparks while removing low-alpha noise in the glow.
    const pixels=ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height)
    for(let i=3;i<pixels.data.length;i+=4){
      const a=pixels.data[i]
      pixels.data[i]=a<22 ? 0 : Math.round(a/17)*17
    }
    ctx.putImageData(pixels,0,0)
    return ctx.canvas.toDataURL('image/webp',.82).split(',')[1]
  })
  await writeFile(new URL('images/memory-frames.webp',landing),Buffer.from(data,'base64'))
} finally {await browser.close()}
