// Optional distribution build. Keep the two ZIP files out of both the
// application shell cache and the deployable site archive.
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { unzipSync, zipSync } from 'three/addons/libs/fflate.module.js'

const folder = 'dist/download'
const site = {}
for (const file of await readdir('dist', {recursive:true, withFileTypes:true})) {
  if (!file.isFile()) continue
  const path = join(file.parentPath,file.name)
  const key = path.split(sep).slice(1).join('/')
  if (!key.startsWith('download/')) site[key] = await readFile(path)
}
if (!site['index.html'] || !site['shell-worker.js'] || !site['licenses.txt']) {
  throw new Error('Run a production build before packaging Roadframe.')
}
await mkdir(folder, {recursive:true})
const portable = { 'Roadframe.html':await readFile('portable/Roadframe.html') }
const hashes = []
let page = await readFile(new URL('./downloads.html', import.meta.url),'utf8')
for (const [name,files] of [['Roadframe',portable], ['Roadframe-web',site]]) {
  const zip = zipSync(files, {level:8,mtime:new Date(2020,0,1)})
  const verify = unzipSync(zip)
  for (const [file,content] of Object.entries(files)) {
    if (!content.equals(verify[file])) throw new Error('Archive verification failed for '+file)
  }
  const hash = createHash('sha256').update(zip).digest('hex')
  await writeFile(join(folder,name+'.zip'),zip)
  hashes.push(hash+'  '+name+'.zip')
  const size = (zip.length/1048576).toFixed(2)+' MiB'
  page = page.replaceAll('{{'+name+'}}',size)
  console.log(name+'.zip',size,Object.keys(files).length,'files verified')
}
await writeFile(join(folder,'SHA256SUMS.txt'),hashes.join('\n')+'\n')
await writeFile(join(folder,'shibuya.jpg'),await readFile('docs/drive-shibuya.jpg'))
await writeFile(join(folder,'index.html'),page)
