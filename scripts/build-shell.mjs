import { notices } from './notices.mjs'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'

const dir = new URL('../dist/',import.meta.url)
await writeFile(new URL('licenses.txt',dir),await notices())
const worker = await readFile(new URL('./shell-worker.js',import.meta.url),'utf8')
const built = await readdir(new URL('assets/',dir))
const files = [
  'index.html', 'roadframe.svg', 'app-192.png', 'app-512.png', 'manifest.webmanifest',
  ...built.filter(name=>/^(index|three|vehicles|assemble|exhibits|grade|broadway|boulevards|horizon|tileWorker)-.*\.(css|js)$|\.(woff2|bin|jpg)$/.test(name))
    .sort().map(name=>'assets/'+name),
]
const hash = createHash('sha256').update(worker)
let total = 0
for (const name of files) {
  const content = await readFile(new URL(name,dir))
  hash.update(name).update(content)
  total+=content.length
}
const id = hash.digest('hex').slice(0,16)
const headers = 'const VERSION='+JSON.stringify(id)+'\nconst SHELL='+JSON.stringify(files)+'\n'
await writeFile(new URL('shell-worker.js',dir),headers+worker)
console.log(`Offline shell: ${files.length} files, ${Math.round(total/1024)} KiB, ${id}`)
