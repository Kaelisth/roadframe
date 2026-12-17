import { readFile,mkdir,rename } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

// This downloader is a build tool only. Runtime code never uses this API.
const tag='Roadframe scenery build (github.com/Kaelisth/roadframe)'
const md5=bytes=>createHash('md5').update(bytes).digest('hex')
const transport=(url,path)=>execFileSync('curl',['-A',tag,'--max-time','155','--retry','2','-fsSL','-o',path,url])

export async function asset(cache,id) {
  if(!/^[a-z_0-9]+$/.test(id))throw Error('Expected a Poly Haven asset ID')
  await mkdir(cache,{recursive:true})
  const path=join(cache,id+'.json')
  try {await readFile(path)} catch {transport('https://api.polyhaven.com/files/'+id,path)}
  const meta=JSON.parse(await readFile(path,'utf8'))
  const folder=join(cache,id)
  await mkdir(folder,{recursive:true})
  async function get(src){
    const url=new URL(src.url)
    if(url.origin!=='https://dl.polyhaven.org')throw Error('Unexpected Poly Haven asset host')
    const name=join(folder,url.pathname.split('/').at(-1))
    const existing=await readFile(name).catch(()=>undefined)
    if(existing&&md5(existing)===src.md5)return name
    console.log('Fetching',src.url)
    transport(src.url,name+'.part')
    if(md5(await readFile(name+'.part'))!==src.md5)throw Error('Download mismatch for '+name)
    await rename(name+'.part',name)
    return name
  }
  return {
    texture:(type,scale='1k')=>get(meta[type][scale].jpg),
    async model(){
      const src=meta.gltf['1k'].gltf
      const gltf=JSON.parse(await readFile(await get(src),'utf8'))
      const binary=await readFile(await get(src.include[gltf.buffers[0].uri]))
      return {gltf,binary}
    },
  }
}
