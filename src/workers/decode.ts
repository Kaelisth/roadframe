import { midtownSite } from '../map/avenues'
import { classifyRings, VectorTile, type VectorTileFeature } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { tileGroundSize } from '../core/geo'
import { BUILDING_COLORS } from '../core/palette'
import { generateMock } from '../map/mock'
import { roadClasses, type RoadClass, type RoadLine, type TileData, type TileJob } from '../map/types'
import { signedArea, type Point } from './clipping'
import { portalFor } from './transit'
import type { Portal } from '../map/types'
import { label, readPlaces, StreetNames } from './locality'
import { Etoile } from './etoile'
import { Scramble } from './scramble'
import { districtOf } from '../map/manhattan'
import { baySurvey } from './bayBlocks'
import { manhattanSurvey } from './manhattan'
import { ShibuyaShells } from './shibuyaShells'
import { shibuyaSurvey } from './shibuya'
import { fitCarriageways, type Carriageway } from './divided'
import { NativeJoints } from './nativeJoints'
import { TileBuilder, type RoadOptions } from './geometry'

type Tags = VectorTileFeature['properties']
const classes: ReadonlySet<string> = new Set(roadClasses)
const defaults: Record<RoadClass, number> = { motorway: 13, trunk: 14, primary: 13, secondary: 10, tertiary: 8, minor: 6, service: 4 }
const nonMotor = new Set(['pedestrian', 'footway', 'cycleway', 'steps', 'path', 'bridleway', 'platform', 'rail', 'subway', 'tram', 'busway'])
const green = new Set(['grass', 'wood', 'farmland', 'wetland', 'park', 'forest', 'garden', 'recreation_ground', 'scrub'])

function numeric(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return
  const n = typeof value === 'number' ? value : Number.parseFloat(value)
  return Number.isFinite(n) ? n : undefined
}

function positive(value: unknown) {
  const n = numeric(value)
  return n && n > 0 ? n : undefined
}

function isLink(tags: Tags) {
  const link = tags.class + '_link'
  return tags.subclass === link || tags.highway === link || [1,'1',true,'true','yes'].includes(tags.ramp)
}

function roadOptions(tags: Tags, featureId: string): RoadOptions | undefined {
  const roadClass = String(tags.class)
  if (!classes.has(roadClass) || nonMotor.has(String(tags.subclass)) || nonMotor.has(String(tags.highway))) return
  const access = String(tags.motorcar ?? tags.motor_vehicle ?? tags.vehicle ?? tags.access ?? '').trim().toLowerCase()
  if (access === 'private' || access === 'no') return
  const lanes = positive(tags.lanes)
  const width = positive(tags.width) ?? (lanes ? lanes * 3.25 + 0.75 : defaults[roadClass as RoadClass])
  const way = String(tags.oneway ?? '').toLowerCase()
  const oneWay = way === '-1' || way === 'reverse' ? -1 : ['1', 'yes', 'true'].includes(way) ? 1 : 0
  const bridge = tags.brunnel === 'bridge' || tags.bridge === 'yes' || tags.bridge === 1
  const tunnel = tags.brunnel === 'tunnel' || tags.tunnel === 'yes' || tags.tunnel === 1
  return {
    class: roadClass as RoadClass, width: Math.max(2.2, Math.min(50, width)), lanes,
    layer: numeric(tags.layer) ?? (bridge ? 1 : tunnel ? -1 : 0),
    oneWay,
    ...label(tags), id: featureId, access: access || 'unspecified', bridge, tunnel,
  }
}

/** A Route 3 way can extend a kilometre beyond the surveyed profile.
 * Keep its divided width across the next parent cut. When the label
 * lives on a separate layer, inspect the part in this tile only. */
function isRouteThree(road:RoadOptions,path:Point[],names?:StreetNames){
  const route='首都高速3号渋谷線'
  if(road.name)return road.name.startsWith(route)
  if(!names)return false
  // The label index stores only traces in the requested tile. Sampling
  // the source polyline retains all its bends without adding a fictitious
  // chord when a road briefly leaves and re-enters the tile.
  const probe:Pick<RoadLine,'points'|'roadClass'|'layer'|'name'>={
    points:Float32Array.from(path.flatMap(p=>[p.x,p.z])),roadClass:road.class,layer:road.layer??0,
  }
  names.assign(probe)
  return probe.name?.startsWith(route)
}

function footprintNoise(hashX: number, hashZ: number): number {
  let hash = Math.imul(Math.round(hashX), 0x45d9f3b) ^ Math.imul(Math.round(hashZ), 0x27d4eb2d)
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b)
  return ((hash ^ (hash >>> 13)) >>> 0) / 0x100000000
}

/** Decode a native tile, or overzoom its native parent into the requested tile. */
export function buildLive(job: TileJob, compact = false): TileData {
  if (!job.bytes?.byteLength) throw new Error('Empty MVT response')
  const tile = new VectorTile(new Pbf(new Uint8Array(job.bytes)))
  if (Object.keys(tile.layers).length === 0) throw new Error('MVT response has no layers')
  const source = job.sourceId ?? job.id
  const factor = 2 ** (job.id.z - source.z)
  if (factor < 1) throw new Error('Source tile must contain its display tile')
  const childX = ((job.id.x % factor) + factor) % factor
  const childY = job.id.y % factor
  const builder = new TileBuilder(job.size, job.id, job.planOnly, compact,job.valley,job.marine)
  builder.setBasin(job.id,job.unregistered)
  const local = (extent: number) => {
    const m = factor * job.size / extent
    return (p: {x: number; y: number}) => ({ x: p.x * m - childX * job.size, z: p.y * m - childY * job.size })
  }
  const etoile=Etoile.forTile(job.id,job.size)
  const midtown=midtownSite(job.id)
  const names = tile.layers.transportation_name
  const matcher = names && new StreetNames()
  if (names) matcher.read(names,local(names.extent),job.size)
  const poi = tile.layers.poi
  const places = poi && readPlaces(poi, local(poi.extent), job.size)
  const entrances = places?.filter(p=>p.kind === 'metro') ?? []
  const portals: Portal[] = []
  const blocks=job.planOnly?undefined:job.buildings
  const district=blocks&&districtOf(job.id)
  const bay=district==='bay'?blocks:undefined
  const shells=blocks&&district==='shibuya'&&tile.layers.building ? new ShibuyaShells(blocks) : undefined
  // Road and survey packets are independent. Prepare the actual lane
  // footprints before constructing any ground storeys or their fixtures.
  const plaza = tile.layers.building && tile.layers.transportation && Scramble.forTile(job.id, job.size)
  const ways:{path:Point[];road:RoadOptions}[]=[]
  const twins:Carriageway[]=[]
  const parentSize=tileGroundSize(source)*(job.size/tileGroundSize(job.id))
  const joints=new NativeJoints()
  let survey:{count:number;replaces:(polygon:Point[][])=>boolean}|undefined
  for (const name of ['transportation','building','landcover','park','water']) {
    if(name==='building'){
      survey = bay ? baySurvey(bay,builder) :
        blocks&&district!=='shibuya'?manhattanSurvey(blocks,builder):
        tile.layers.building&&(etoile?.survey(job.id,builder)??shibuyaSurvey(job.id,job.size,builder,shells))
    }
    const layer = tile.layers[name]
    if (!layer) continue
    const project = local(layer.extent)
    for (let index = 0; index < layer.length; index++) {
      const feature = layer.feature(index)
      const props = feature.properties
      if (name === 'transportation') {
        if (feature.type !== 2) continue
        const key = feature.id === undefined ? `mvt/${source.z}/${source.x}/${source.y}/${index}` : String(feature.id)
        const opts = roadOptions(props, key)
        if (opts) {
          for (const line of feature.loadGeometry()) {
            if (line.length < 2) continue
            const road = { ...opts }
            joints.observe(road,line,layer.extent)
            const path=line.map(project)
            if (road.oneWay && !road.lanes && !positive(props.width)) {
              // OMT represents motorway_link as class=motorway, ramp=1.
              // Its street label may be identical to the through road's.
              if (isLink(props)) {
                if (road.class==='motorway') road.inferredRamp=true
              } else if (road.class==='motorway' && road.bridge && isRouteThree(road,path,matcher)) {
                road.width=7.52
                road.lanes=2
              } else if ((road.class==='primary'||road.class==='secondary')&&road.layer===0&&
                  !road.bridge&&!road.tunnel) {
                const m=parentSize/layer.extent
                twins.push({path:line.map(p=>({x:p.x*m,z:p.y*m})),road})
              }
            }
            ways.push({path,road})
          }
        }
        continue
      }
      if (feature.type !== 3) continue
      if (name === 'building' && [true, 1, 'true', 'yes'].includes(props.hide_3d)) continue
      // Large administrative boundaries include city centres, lakes and
      // rivers. Do not blanket all of e.g. Fuji-Hakone-Izu park with grass.
      if (name==='park' && ['national_park','protected_area','historic_site','historic','historic_district'].includes(String(props.class))) continue
      if (name === 'landcover' && !green.has(String(props.class)) && !green.has(String(props.subclass))) continue
      for (const polygon of classifyRings(feature.loadGeometry())) {
        const rings = polygon.map(ring => ring.map(project))
        if (name === 'building') {
          if (survey?.replaces(rings)) continue
          const base = Math.max(0, numeric(props.render_min_height) ?? numeric(props.min_height) ?? 0)
          const tagged = numeric(props.render_height) || numeric(props.height)
          const anchor = polygon[0][0]
          const noise = footprintNoise(source.x * layer.extent + anchor.x, source.y * layer.extent + anchor.y)
          const height = tagged && tagged > 0 ? tagged : base + Math.min(45, 6 + Math.sqrt(Math.abs(signedArea(rings[0]))) * (0.2 + noise * 0.9))
          if(builder.isTollCanopy(rings[0],height))continue
          const site=midtown?.(rings[0],height,base)
          // A mast and a staircase are neither glass skyscrapers nor shops.
          // Preserve their map footprint and replace only the visible volume.
          if (site==='stairs'||site==='mast') {
            builder.reserved(rings,height)
            continue
          }
          const portal = height <= 5 && base === 0 ? portalFor(rings[0],entrances,job.size) : undefined
          if (portal) {
            builder.portal(portal,rings)
            portals.push(portal)
            continue
          }
          builder.building(rings, height, base, BUILDING_COLORS[Math.floor(noise * BUILDING_COLORS.length)], Math.floor(noise * 4096) * 2.8,site==='tower'?height:undefined)
        } else builder.area(name === 'water' ? 'water' : 'park', rings,undefined,!['swimming_pool','pond','fountain'].includes(String(props.class)))
      }
    }
    if(name==='transportation'){
      // Keep feature order and resolve native edge witnesses before
      // clipping to a display tile discards the out-of-tile half.
      joints.resolve()
      if (twins.length>1) fitCarriageways(twins,parentSize)
      for(const {path,road} of ways){
        if (plaza) plaza.road(builder,path,road)
        else if (etoile) etoile.road(builder,path,road)
        else builder.road(path,road)
      }
      ways.length=0
    }
  }
  if (plaza) builder.plaza(plaza)
  if (etoile && tile.layers.transportation && tile.layers.building) builder.plaza(etoile)
  const data = builder.finish(job.id,job.source==='archive'?'archive':'live')
  if(shells && data.meshes.buildings)data.envelopes=shells.append(data.meshes.buildings)
  if (survey?.count) data.surveyCount = survey.count
  if(matcher)for(const line of data.centerlines)matcher.assign(line)
  if (places?.length) data.places = places
  if (portals.length) data.portals = portals
  return data
}

export function buildMock(job: TileJob, compact = false): TileData {
  const builder = new TileBuilder(job.size, job.flatGrid ? undefined : job.id, job.planOnly, compact,job.valley,job.marine)
  generateMock(builder, job.id.x, job.id.y, job.id.z, job.size,job.fronts)
  return builder.finish(job.id, 'mock')
}
