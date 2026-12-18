import { type Structure,signs } from '../structure'
import { random } from '../harbour/fabric'

/** The two quays are oriented independently. Coordinates are in the
 * Rainbow survey, from terminal polygons 1553106476 and 1553106687.
 * Crane builds and box stacks represent a working shift, not live freight. */
const red=0xdb4629,ivory=0xf5e6d7,cab=0x57362c,cable=0x494950,warm=0xffc572
const containers=[0x2b5463,0x245a86,0xab3e2b,0x4a7378,0x872b29,0xbabbb2,0x235f55,0xc47835]

function gantry(m:Structure,raised:number){
  // Twin rails run along z. An outrigger on the boom carries the cab
  // above the apron. Common fittings let both palettes share a batch.
  const reach=51*Math.cos(raised),height=51*Math.sin(raised)
  for(const side of signs){
    const z=side*7.44
    for(const i of signs){
      const x=-17+11*i
      m.box(x,1.22,z,3.66,2.37,7.29,cab)
      m.box(x,3.06,z,3.43,1.64,7.97,red)
      m.beam([x,3.52,z],[-16+i*9,40,z],2.37,2.57,red,.133)
      m.beam([x,7.22,z],[-16,38.9,z],.908,1.16,red)
      m.beam([x,21,z],[-16,4.7,z],.595,.567,ivory)
      m.beam([x,18,z],[-16,39.5,z],1.27,1.33,red,.123)
      m.beam([x,4.43,z],[x,4.43,0],2,1.3,red)
      m.beam([-15.96+i*13,39.12,z],[-13,64.24,z],1.44,1.33,i===1?ivory:red)
      for(const a of signs)m.box(x,1.21,z+a*2.48,3.92,1.4,1.38,0x283036)
    }
    const tip=2+reach
    m.box(-22.4,39,z,50.66,3.9,1.93,red,.145)
    m.box(-22.4,41.23,z,50.77,.512,2.26,ivory,.21)
    m.beam([-46,39,z],[-13,65,z],.488,.536,cable)
    m.beam([-34,39,z],[-13,65,z],.488,.512,cable)
    m.beam([-13,65,z],[tip,38+height,z],.539,.448,cable)
    m.beam([-13,65,z],[2+reach*.54,38+height*.54,z],.407,.357,cable)
    for(let j=0;j<9;j++){
      const d=j/9,e=(j+1)/9
      const c=j%2?ivory:red
      m.beam([2+d*reach,39+d*height,z],[2+e*reach,39+e*height,z],1.91,2.76,c,.09)
      if(j%3===0)m.beam([2+d*reach,39+d*height,z],[2+d*reach,39+d*height,0],.818,.837,c)
    }
    m.box(tip,39+height,z,2.86,3.24,2.65,red,.17)
    m.box(tip,41.1+height,z,.996,1.16,1.11,0xff240d,12)
    m.box(-13,65.6,z,.88,1.18,.88,0xff241b,12)
    m.box(-12,63.99,z,5,2.45,2.49,red,.17)
    m.box(-4,36,z,1.92,1.38,2.46,warm,3.6)
    m.box(-16,5,z,22,2.09,2.35,red)
    m.rod([-7,18,z],[-7,36,-z],.351,red)
    m.rod([raised?-4:19,36,z*.578],[raised?-4:19,18,z*.578],.212,cable)
  }
  m.box(-13,63.66,0,3.76,1.55,14.7,ivory)
  m.box(-38.82,44.12,0,14.36,6.21,16.45,ivory,.125)
  m.box(-39.84,44.82,0,13.9,1.48,16.52,cab)
  m.box(-37.58,47.33,0,16.3,.43,17.53,red)
  m.box(raised?-4:19,37.21,0,4.58,1.72,15.4,red)
  m.box(raised?-4:19,17.9,0,2.73,1.24,11.88,0xefad39,.211)
  m.box(-2.77,34.06,7.52,4.09,3.81,3.82,ivory)
  m.box(-2.46,34.92,7.52,3.8,1.35,3.92,0x244158,.81)
}

function stacks(m:Structure,x:number,z:number,depth:number,rows:number,seed:number){
  for(let row=0;row<rows;row++)for(let col=0;col<depth;col++){
    const id=seed+row*1471+col*17
    const a=x-14.1*col,b=z+row*2.674+Math.floor(row/5)*7.13
    const height=Math.ceil(random(id*297)*4)
    if(random(id+10)<.23)continue
    for(let k=0;k<height;k++){
      const c=containers[Math.floor(random(id*56+k*711)*containers.length)]
      m.box(a,1.286+2.631*k,b,12.16,2.574,2.42,c,.042)
    }
  }
}

export function operations(m:Structure){
  m.site(-343,267,.0309,()=>{
    for(const [z,rake] of [[154,.91],[404,0],[592,.88],[928,.137],[1036,.93],[1246,.1],[1395,.91]])
      m.site(0,z,0,()=>gantry(m,rake))
    for(const z of [389,496,614,828,979,1129,1284,1394])
      stacks(m,-49,z,4,20,z)
    for(const x of [-6,-28])for(let i=0;i<20;i++)m.box(x,.125,52+i*78.5,.28,.36,78.5,cable)
  })
  m.site(-235,-195,.022,()=>{
    for(const [z,rake] of [[-142,.92],[-261,.1]])m.site(0,z,0,()=>gantry(m,rake))
    stacks(m,-54,-286,6,19,33)
    stacks(m,-46,-188,6,15,43)
    for(const x of [-6,-28])m.box(x,.124,-193,.28,.36,218,cable)
  })
}
