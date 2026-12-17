import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

// Keep the build inputs identifiable and reusable across both extracts.
// Override the template explicitly for a later data refresh.
const template=process.env.ROADFRAME_TILE_TEMPLATE ||
  'https://tiles.openfreemap.org/planet/20261214_190122_pt/{z}/{x}/{y}.pbf'
export async function parent(cache,{x,y,z}) {
  const file=join(cache,`${z}-${x}-${y}.pbf`)
  try {return await readFile(file)} catch {
    const url=template.replace('{z}',z).replace('{x}',x).replace('{y}',y)
    execFileSync('curl',['--compressed','-fSsL','--max-time','35','--retry','2','-o',file,url])
    return await readFile(file)
  }
}
