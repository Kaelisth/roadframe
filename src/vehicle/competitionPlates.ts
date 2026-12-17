import { Panels } from './panels'
import { merge } from '../visuals/shapes'
import type { BufferGeometry } from 'three'

// Black enamel, four rounded captive screws, and raised cream letters.
// A slip-on race plate covers the car's road registration for this event.
const marks:Record<string,string>={
  S:'111100111001111',O:'111101101101111',L:'100100100100111',
  K:'101101110101101',A:'111101111101101',I:'111010010010111',
  R:'110101110101101',E:'111100110100111',
  '0':'111101101101111','1':'010110010010111','3':'111001011001111',
  '5':'111100111001111','8':'111101111101111','9':'111101111001111',
}

export function numbered(trim:BufferGeometry,id:number) {
  const panel=new Panels()
  const [y,z,w,h]=[[.636,2.237,.396,.152],[.746,2.103,.418,.121],[.496,2.253,.468,.122]][id]
  const rim=[0xeeb232,0x29bb99,0xef204e][id]
  panel.box(0,y,z,w,h,.012,0x101826,.006)
  panel.box(0,y+h*.43,z+.007,w*.953,.008,.004,rim)
  for(const side of [-1,1])for(const dir of [-1,1])
    panel.box(side*w*.465,y+h*.272*dir,z+.007,.01,.01,.006,0xc6c9cc,.003)
  const labels=['SOL35','KAI08','REI91']
  const step=w*.035
  for(const [i,digit] of [...labels[id]].entries()){
    const a=(i-2)*4.28+(i>=3?.59:-.4)
    const ink=i<3?0xf7efd7:rim
    for(let j=0;j<15;j++)if(marks[digit][j]==='1')
      panel.box((a+(j%3)-1)*step,y+(2-Math.floor(j/3))*h*.119,z+.008,
        step*1.04,h*.125,.005,ink)
  }
  return merge([trim,panel.finish()])
}
