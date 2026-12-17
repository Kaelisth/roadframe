import type { Scene, Vector3 } from 'three'
import type { LocalFrame } from '../core/geo'
import type { RoadIndex } from '../map/roadIndex'
import type { TileStream } from '../map/stream'
import type { MeshData, Place, Portal } from '../map/types'
import { arcade, type FacadeRun } from './arcade'
import { bench, blade, busStop, dispenser, planter, rail, subway } from './promenade'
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
    result.push({
      x:pose.x+positions[k+6]*pose.scale-nz*from, z:pose.z+positions[k+8]*pose.scale+nx*from, nx,nz,
      length,from,to,distance,nearest:to-t,base:positions[k+1],top:positions[k+4],height:facade[j*4+2]/32,seed:facade[j*4+3],
    })
  }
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
    for (const p of portals.slice(0,11)) subway(k,p,region)
    const used = new Set<Place>()
    const occupied: Place[] = []
    let stops=0
    for (const p of places) {
      if (stops>=6 || (p.kind!=='bus' && p.kind!=='metro')) continue
      if (portals.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<7) || occupied.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<8)) continue
      const street=this.roads.query(p.x,p.z,23).filter(s=>!s.line.layer).sort((a,b)=>a.distance-b.distance)[0]
      if (!street || street.distance<street.width*.5+.48) continue
      const side=(p.x-street.x)*street.tz-(p.z-street.z)*street.tx>0?-1:1
      k.frame(p.x,p.z,side*street.tz,-side*street.tx)
      busStop(k,p,region,.48)
      occupied.push(p)
      stops++
    }
    const survey=this.frame.toLocal(139.7004,35.6595)
    const streets = new Set<string>()
    if (region==='tokyo' && Math.hypot(x-survey.x,z-survey.z)<111 && this.stream.stats().source!=='mock') {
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
        k.frame(dx,dz,s?tx:nx,s?tz:nz)
        blade(k,{name,nameEn},region,y,s?sign:1)
        streets.add(name)
      }
      if (salt%3===1 && w.length>9) {
        k.frame(wx+nx*.658,wz+nz*.658,nx,nz)
        rail(k,y,Math.min(w.length-1.6,9),region==='paris'?0x204a44:0x636b6e)
      }
      k.frame(wx-nx*.89,wz-nz*.89,nx,nz)
      if (salt%4===0) bench(k,0,y,0)
      else if (w.length>8) planter(k,.96,y,0,salt)
      if (k.available<2440) break
    }
    for (const wall of walls) {
      if (k.available<130) break
      if (wall.distance<39 && wall.base<.65) {
        const px=wall.x+wall.nz*wall.nearest, pz=wall.z-wall.nx*wall.nearest
        const front = this.roads.query(px,pz,13).filter(s=>s.line.layer===0)
        if (front.length) wall.clearance=Math.min(...front.map(s=>s.distance-s.width/2))
      }
      arcade(k,wall,region,places,used)
    }
    k.commit()
  }

  private hachikoPlaza(k: DetailKit,x: number,z: number) {
    // The forecourt is unusually wide. Keep street furniture by the
    // measured edges instead of the narrower default OSM shoulders.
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
