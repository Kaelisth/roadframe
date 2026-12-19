import { sectionGap } from '../map/streetJoint'
import { elevated } from '../map/eastRiver'
import { hasShowcase } from '../map/scrambleFronts'
import type { Scene, Vector3 } from 'three'
import type { LocalFrame } from '../core/geo'
import type { RoadIndex } from '../map/roadIndex'
import type { TileStream } from '../map/stream'
import type { MeshData, Place, Portal } from '../map/types'
import { arcade, type FacadeRun } from './arcade'
import { bench, blade, busStop, dispenser, planter, rail, subway } from './promenade'
import { collectVerandas,dressVerandas } from './ryokan'
import { DetailKit } from './detailKit'

type Transform = ReturnType<LocalFrame['tileTransform']>
interface Walk { x:number; z:number; tx:number; tz:number; length:number; y:number; d:number; salt:number }

/** Recover the physical facade frames from the already-transferred vertex
 * attributes. Only a uint32 wall index per eligible edge travels in addition. */
export function facingWalls(mesh: MeshData, pose: Transform, x: number, z: number, result: FacadeRun[]) {
  const { wallStarts, facade, positions } = mesh
  if (!wallStarts || !facade) return
  const cx = (x-pose.x)/pose.scale, cz = (z-pose.z)/pose.scale
  for (let i=0; i<wallStarts.length; i++) {
    const j=wallStarts[i], k=j*3
    const dx = positions[k+6]-positions[k], dz = positions[k+8]-positions[k+2]
    const ax = cx-positions[k], az = cz-positions[k+2]
    if (Math.abs(ax) > 91+Math.abs(dx) || Math.abs(az)>91+Math.abs(dz)) continue
    const size = Math.hypot(dx,dz)
    if (size < 2.85) continue
    const nx = dz/size, nz = -dx/size
    const outward = ax*nx+az*nz
    if (outward < .35 || outward > 88) continue
    const t = Math.min(size,Math.max(0,(ax*dx+az*dz)/size))
    const distance = Math.hypot(ax-dx*t/size,az-dz*t/size)
    if (distance > 88) continue
    const length=facade[j*4+1]/32, from=length-facade[j*4+8]/32, to=length-facade[j*4]/32
    const datum=mesh.footings?.[i]??0
    result.push({
      x:pose.x+positions[k+6]*pose.scale-nz*from, z:pose.z+positions[k+8]*pose.scale+nx*from, nx,nz,
      parcel:Math.max(0,-8192-(mesh.uvs?.[j*2]??0)),era:facade[j*4+3]>>14,
      length,from,to,distance,nearest:to-t,datum,base:positions[k+1]-datum,top:positions[k+4]-datum,height:facade[j*4+2]/32,seed:facade[j*4+3]&4095, attic:!!(facade[j*4+3]&4096),
    })
  }
}

/** Free metres along the complete frontage, including any side street,
 * adjacent tile, or ramp reaching street level near its far corner. */
export function clearance(roads:RoadIndex,ax:number,az:number,bx=ax,bz=az) {
  let margin=Infinity
  for(const h of roads.query((ax+bx)*.5,(az+bz)*.5,28+Math.hypot(ax-bx,az-bz)*.5)){
    if(Math.abs(elevated(h.crossing,h.x,h.z))>4.4)continue
    const gap=sectionGap(ax,az,bx,bz,h.ax,h.az,h.bx,h.bz)
    margin=Math.min(margin,Math.sqrt(gap)-h.width*.5)
  }
  return margin
}

/** A bounded moving high-detail layer. The tile mesh remains a self-contained
 * lower LOD. Draw order is stable for a whole street, even on a tile swap. */
export class District {
  private kit?: DetailKit
  private x = Infinity
  private z = Infinity
  private revision = -1
  private region = ''

  constructor(private scene: Scene, private frame: LocalFrame, private stream: TileStream, private roads: RoadIndex) {}

  update(position: Vector3, region: string, enable: boolean, night: number) {
    if (!enable) { this.dispose(); return }
    const {x,z} = position
    const k = this.kit ??= new DetailKit(this.scene,this.stream.sightline)
    k.night.value=night
    if (this.revision === this.roads.revision && this.region === region && (x-this.x)**2+(z-this.z)**2 < 11**2) return
    this.x=x; this.z=z
    this.region=region
    this.revision=this.roads.revision
    const verandas:Parameters<typeof collectVerandas>[4]=[]
    const walls: FacadeRun[] = [], places: Place[] = [], portals: Portal[] = [], walks: Walk[] = []
    for (const tile of this.stream.activeTiles()) {
      const pose=this.frame.tileTransform(tile.id)
      const size=this.frame.tileSize(tile.id.z)
      if (x<pose.x-106 || x>pose.x+size+106 || z<pose.z-106 || z>pose.z+size+106) continue
      const mesh=tile.meshes.buildings
      if (mesh) facingWalls(mesh,pose,x,z,walls)
      const near = <T extends Place | Portal>(list: T[] | undefined, out: T[]) => {
        if (!list) return
        for (const p of list) {
          const px=p.x*pose.scale+pose.x, pz=p.z*pose.scale+pose.z
          if ((px-x)**2+(pz-z)**2<101**2) out.push({...p,x:px,z:pz})
        }
      }
      near(tile.places,places)
      near(tile.portals,portals)
      if(tile.furniture?.verandas)collectVerandas(tile.furniture.verandas,pose,x,z,verandas)
      const w=tile.furniture?.walks
      if (!w) continue
      for (let i=0;i<w.length;i+=5) {
        const px=w[i]*pose.scale+pose.x, pz=w[i+1]*pose.scale+pose.z
        const d=Math.hypot(px-x,pz-z)
        if (d>69) continue
        walks.push({x:px,z:pz,tx:Math.sin(w[i+2]),tz:Math.cos(w[i+2]),length:w[i+3],y:w[i+4],d,
          salt:Math.abs(Math.round(w[i]*11+43*w[i+1]))})
      }
    }
    walls.sort((a,b)=>a.distance-b.distance)
    walks.sort((a,b)=>a.d-b.d)
    k.begin()
    k.grade=this.stream.grade
    for (const p of portals.slice(0,11)){
      const dx=p.tx*p.length*.5,dz=p.tz*p.length*.5
      if(clearance(this.roads,p.x-dx,p.z-dz,p.x+dx,p.z+dz)>p.width*.5+.18)subway(k,p,region)
    }
    const used = new Set<Place>()
    const occupied: Place[] = []
    let stops=0
    for (const p of places) {
      if (stops>=6 || (p.kind!=='bus' && p.kind!=='metro')) continue
      if (portals.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<7) || occupied.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<8)) continue
      const street=this.roads.query(p.x,p.z,23).filter(s=>!s.line.layer).sort((a,b)=>a.distance-b.distance)[0]
      if (!street || clearance(this.roads,p.x,p.z)<.85) continue
      const side=(p.x-street.x)*street.tz-(p.z-street.z)*street.tx>0?-1:1
      k.frame(p.x,p.z,side*street.tz,-side*street.tx)
      busStop(k,p,region,.48)
      occupied.push(p)
      stops++
    }
    const survey=this.frame.toLocal(139.7004,35.6595)
    const streets = new Set<string>()
    const measured=region==='tokyo' && this.stream.stats().source!=='mock'
    if (measured && Math.hypot(x-survey.x,z-survey.z)<111) {
      this.hachikoPlaza(k,survey.x,survey.z)
      streets.add('道玄坂')
      streets.add('神宮通り')
    }
    for (const w of walks.slice(0,24)) {
      const { x:wx,z:wz,y,tx,tz,salt } = w
      const street = this.roads.query(wx,wz,19).filter(r=>r.line.layer===0)
        .sort((a,b)=>a.distance-b.distance)[0]
      if (!street) continue
      // Keep the pedestrian lane free. The fixed objects sit either beside
      // the kerb or behind the walking line, facing passing traffic.
      const sign = (street.x-wx)*tz-(street.z-wz)*tx > 0 ? 1 : -1
      const nx=tz*sign,nz=-tx*sign
      const { name, nameEn }=street.line
      if (name && !streets.has(name) && streets.size<5) {
        const s = region==='tokyo'?1:0
        const dx = wx+nx*.53, dz = wz+nz*.53
        if(clearance(this.roads,dx,dz)>.48){
          k.frame(dx,dz,s?tx:nx,s?tz:nz)
          blade(k,{name,nameEn},region,y,s?sign:1)
          streets.add(name)
        }
      }
      if (salt%3===1 && w.length>9) {
        const d=Math.min(w.length-1.6,9)*.5,px=wx+nx*.658,pz=wz+nz*.658
        if(clearance(this.roads,px-tx*d,pz-tz*d,px+tx*d,pz+tz*d)>.17){
          k.frame(px,pz,nx,nz)
          rail(k,y,d*2,region==='paris'?0x204a44:0x636b6e)
        }
      }
      const px=wx-nx*.89,pz=wz-nz*.89
      if(clearance(this.roads,px-1.55*tx,pz-1.55*tz,px+1.55*tx,pz+1.55*tz)<.54)continue
      k.frame(px,pz,nx,nz)
      if (salt%4===0) bench(k,0,y,0)
      else if (w.length>8) planter(k,.96,y,0,salt)
      if (k.available<2440) break
    }
    if(verandas.length)dressVerandas(k,verandas,places,this.roads,used)
    for (const wall of walls) {
      if (k.available<130) break
      if (wall.base<.65) {
        const {x,z,nx,nz,from,to}=wall
        wall.clearance=clearance(this.roads,x+nz*from,z-nx*from,x+nz*to,z-nx*to)
        if(wall.clearance<.53)continue
      }
      if (measured && hasShowcase(wall.seed,wall.x-survey.x,wall.z-survey.z)) continue
      if (region==='tokyo' && wall.seed===2289 &&
          Math.hypot(wall.x-survey.x-60,wall.z-survey.z-39)<40) continue
      arcade(k,wall,region,places,used)
    }
    k.commit()
  }

  private hachikoPlaza(k: DetailKit,x: number,z: number) {
    // The forecourt is unusually wide. Keep street furniture by the
    // measured edges instead of the narrower default OSM shoulders.
    for(const s of [-1,1]) {
      k.frame(x+20.8+s*4.61,z+48.8,-s,0)
      bench(k,0,.286,0)
      for(const d of [-1.85,1.85]) planter(k,d,.286,0,7)
    }
    const sign=k.signs.add({name:'渋 谷 駅',nameEn:'SHIBUYA  STATION'},'station','tokyo')
    const entrance=k.signs.add({name:'ハチ公改札',nameEn:'Hachikō Gate'},'station','tokyo')
    // Fit independent portals to the two visible edges of the surveyed
    // 12.1 m station building. Recessed glass, ticket guides and eaves.
    for(const [cx,cz,nx,nz,count] of [[62.99,20.24,.008,-.99997,2],[59.05,42.3,-.99486,.1013,7]]) {
      k.frame(x+cx,z+cz,nx,nz)
      const w=count*6.19
      k.box(0,3.21,.11,w,6.13,.34,0x303940,.37)
      k.box(0,1.967,.297,w-.05,3.51,.053,0x16222a,.16,.09)
      k.box(0,5.54,.365,w,1.869,.286,0xc8d0cf,.25,.16)
      k.box(0,6.39,.53,w,.17,.101,0x20895e,.15,.3)
      k.box(0,4.374,.919,w+.32,.306,2.65,0x657177,.45)
      k.box(0,4.16,2.113,w,.128,.223,0xdde1d5,.3)
      k.box(0,4.811,.532,w,.16,.095,0x398560,.3,.68)
      k.box(0,7.41,.535,w,.18,1.12,0x667071,.27)
      k.box(0,5.563,.548,6.817,1.34,.13,0xffffff,.15,.46,sign)
      for(let j=0;j<=count;j++) {
        const dx=6.19*j-w*.5
        k.box(dx,2.18,1.835,.318,4.16,.354,0xbac3c2,.5)
        k.box(dx,.76,1.833,.351,.972,.397,0x4b525b,.27)
        if(j===count) break
        const a=dx+3.085
        k.box(a,4.163,1.177,5.68,.072,.277,0xffedd0,.07,2.6)
        k.box(a,3.56,.349,5.767,.778,.275,0x30393f,.15)
        if(j%3===0) k.box(a,3.55,.506,3.069,.691,.068,0xffffff,0,.49,entrance)
        else k.box(a,3.705,.506,5.325,.13,.066,0xf1f5eb,.16,.63)
        for(const d of [-2,-1,0,1,2]) {
          k.box(a+d,1.879,.371,.053,2.752,.083,0xafb9be,.54)
          k.box(a+d,.806,.873,.237,.692,1.073,0x95a1a6,.46)
          k.box(a+d,1.152,.873,.242,.055,1.08,0x243136,.41)
          k.box(a+d,.947,1.418,.142,.093,.024,0x5cf09f,.04,1.48)
        }
      }
    }
    k.frame(x+66.383,z+4.71,-.9981,.0605)
    k.box(0,6.963,.05,12.7,1.352,.28,0x37494d,.32)
    k.box(0,6.966,.206,6.27,1.14,.066,0xffffff,0,.39,sign)
    k.frame(x-40,z-13.76,-.12,.993)
    rail(k,.504,12,0x586677)
    k.frame(x-18.9,z-12.77,-.12,.993)
    rail(k,.5,4.9,0x475669)
    k.frame(x-34.8,z+3.64,.13,-.992)
    rail(k,.5,9.7,0x586677)
    k.frame(x-26.3,z+7.4,.2,-.98)
    planter(k,0,.5,0,3)
    k.frame(x-29.8,z-19.92,-.12,.993)
    dispenser(k,.63,.5,0,true)
    dispenser(k,-.48,.5,0,false)
    k.frame(x-31,z-18.15,-.12,.993)
    planter(k,0,.5,0,2)
    k.frame(x-39.7,z+6.86,.14,-.99)
    bench(k,0,.5,0)
    planter(k,2.36,.5,0,5)
    k.frame(x-14.5,z-12.44,.989,.145)
    blade(k,{ name:'道玄坂',nameEn:'Dōgenzaka' },'tokyo',.5,-1)
    k.frame(x+8.35,z-15.5,-.21,.978)
    blade(k,{ name:'神宮通り',nameEn:'Jingū-dōri' },'tokyo',.5,1)
  }

  dispose() {
    if (!this.kit) return
    this.kit.dispose()
    this.kit = undefined
    this.revision = -1
  }
}
