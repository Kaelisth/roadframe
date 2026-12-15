// Separate export for browsers which cannot open a hosted preview. Keep the
// normal build split and lazy: no embedded worker / decoder cost on the web.
import { notices } from './notices.mjs'
import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { readFile, mkdir, writeFile } from 'node:fs/promises'

const file = async (name, mime) => 'data:'+mime+';base64,'+(await readFile('public/'+name)).toString('base64')
const result = await build({
  configFile:false,
  mode:'portable',
  base:'./',
  resolve:{alias:[
    {find:/^\.\/createTileWorker$/,replacement:fileURLToPath(new URL('../src/workers/inlineTileWorker.ts',import.meta.url))},
    {find:/^three$/,replacement:fileURLToPath(import.meta.resolve('three/src/Three.js'))},
  ]},
  build:{
    write:false, cssCodeSplit:false, assetsInlineLimit:4_000_000,
    modulePreload:false, chunkSizeWarningLimit:4000,
    rollupOptions:{output:{inlineDynamicImports:true}},
  },
})
const parts = result.output
const main = parts.find(asset=>asset.type==='chunk' && asset.isEntry)
const style = parts.find(asset=>asset.fileName.endsWith('.css'))
const page = parts.find(asset=>asset.fileName==='index.html')
if (!main || !style || !page || parts.some(part=>![main,style,page].includes(part)))
  throw new Error('The portable build requires one script, one stylesheet and one page.')

const logo = await file('google-maps-white.png','image/png')
const script = main.code.replaceAll('./google-maps-white.png',logo).replace(/<\/script/gi,'<\\/script')
const credits = (await notices()).replace(/<\/script/gi,'<\\/script')
const html = page.source
  .replace('</body>',()=>'<script type="text/plain" id="third-party-notices">'+credits+'</script></body>')
  .replace(/<link rel="(apple-touch-icon|manifest)"[^>]*>/g,'')
  .replace('./roadframe.svg',await file('roadframe.svg','image/svg+xml'))
  .replace(/<link rel="stylesheet"[^>]*>/,()=>'<style>'+style.source+'</style>')
  .replace(/<script type="module"[^>]*><\/script>/,()=>'<script type="module">'+script+'</script>')
if (!html.includes(logo) || !html.includes(script) || !html.includes(style.source))
  throw new Error('Could not inline the app resources.')
await mkdir('portable',{recursive:true})
await writeFile('portable/Roadframe.html',html)
console.log(`Created portable/Roadframe.html (${Math.round(Buffer.byteLength(html)/1024)} KiB)`)
