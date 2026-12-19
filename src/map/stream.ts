import { boundaries, type Front } from './seams'
import * as THREE from 'three'
import { CoastalMap } from './nautical'
import { BuildingAtlas } from './manhattan'
import { DistrictArchive, preferArchive, readPacked } from './archive'
import { decodeMarin,installMarin,marinSurvey } from './marin'
import { Grade, reliefAt, installRelief } from './grade'
import { decodeRelief, type WildId } from './terrainDecode'
import { offChart } from './woodland'
import { Crossings } from './crossings'
import { limitRim, rimBudget } from './tileMemory'
import { StreetView, TileVisibility } from './visibility'
import { StreetBatches } from './streetBatches'
import { TileMaterials } from '../visuals/materials'
import { StreetFurniture } from '../visuals/streetFurniture'
import { Sightline } from '../visuals/sightline'
import type { CityStrip } from '../visuals/cityStrip'
import type { GroundLight } from '../visuals/groundLight'
import type { Quality } from '../visuals/quality'
import { WorkerPool } from '../workers/client'
import { ZOOM, type LocalFrame } from '../core/geo'
import { groups, type RoadLine, type Source, type SourceMode, type TileData, type TileId } from './types'

const surveys=import.meta.glob<string>('../data/relief/*.bin',{eager:true,query:'?url',import:'default'})
const DEFAULT_TILEJSON = 'https://tiles.openfreemap.org/planet'
const TILEJSON_URL = import.meta.env.VITE_TILEJSON_URL?.trim() || DEFAULT_TILEJSON
const GRID = 2 ** ZOOM
const REQUEST_TIMEOUT = 6000
const RETRY_DELAY = 30_000

interface TileSource {
  template: string
  baseUrl: string
  nativeZoom: number
  tms: boolean
}

class ServiceError extends Error {
  readonly retryDelay: number
  constructor(readonly status: number, retryAfter: string | null) {
    super(`Tile service returned ${status}`)
    const seconds = retryAfter ? Number(retryAfter) : NaN
    const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter ?? '') - Date.now()
    this.retryDelay = Math.max(RETRY_DELAY, Number.isFinite(delay) ? delay : 0)
  }
}

function aborted(): DOMException {
  return new DOMException('Tile request cancelled', 'AbortError')
}

// Keep the timeout running until the body has been consumed too.
async function request<T>(url: string, signal: AbortSignal, read: (res: Response) => Promise<T>): Promise<T> {
  if (signal.aborted) throw aborted()
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, REQUEST_TIMEOUT)
  try {
    const res = await fetch(url, { signal: controller.signal, credentials: 'omit' })
    if (!res.ok) throw new ServiceError(res.status, res.headers.get('retry-after'))
    return await read(res)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
  }
}

function httpUrl(path: string, base: string): string {
  const url = new URL(path, base)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Vector tiles require HTTP or HTTPS')
  return url.href
}

async function fetchSource(signal: AbortSignal): Promise<TileSource> {
  // A custom server may be available on the local network even in offline mode.
  if (TILEJSON_URL === DEFAULT_TILEJSON && typeof navigator !== 'undefined' && navigator.onLine === false)
    throw new Error('Offline')
  const endpoint = httpUrl(TILEJSON_URL, document.baseURI || DEFAULT_TILEJSON)
  const { data, baseUrl } = await request(endpoint, signal, async res => ({ data: await res.json(), baseUrl: res.url || endpoint }))
  const template = data.tiles?.find((value: unknown) => typeof value === 'string' && ['{z}', '{x}', '{y}'].every(key => value.includes(key)))
  if (!template) throw new Error('TileJSON did not return a vector tile template')
  httpUrl(template, baseUrl)
  const nativeZoom = Number.isFinite(data.maxzoom) ? Math.min(ZOOM, Math.max(0, Math.floor(data.maxzoom))) : ZOOM
  return { template, baseUrl, nativeZoom, tms: data.scheme === 'tms' }
}

function parentTile(id: TileId, z: number): TileId {
  const factor = 2 ** (id.z - z)
  return { z, x: Math.floor(id.x / factor), y: Math.floor(id.y / factor) }
}

function tileUrl(source: TileSource, id: TileId): string {
  const y = source.tms ? 2 ** id.z - 1 - id.y : id.y
  const path = source.template.replace('{z}', String(id.z)).replace('{x}', String(id.x)).replace('{y}', String(y))
  return httpUrl(path, source.baseUrl)
}

interface NativeEntry {
  controller: AbortController
  bytes: Promise<ArrayBuffer>
  users: number
  complete: boolean
}

// Several displayed z15 cells can share one native z14 PBF. Each caller has
// its own cancellation, and the last caller leaving cancels an in-flight fetch.
class NativeTiles {
  private entries = new Map<string, NativeEntry>()

  async read(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
    if (signal.aborted) throw aborted()
    let entry = this.entries.get(url)
    if (entry) {
      this.entries.delete(url)
      this.entries.set(url, entry)
    } else {
      const controller = new AbortController()
      entry = { controller, bytes: request(url, controller.signal, res => res.arrayBuffer()), users: 0, complete: false }
      this.entries.set(url, entry)
    }
    const current = entry
    current.users++
    const release = () => {
      current.users--
      if (!current.users && !current.complete && this.entries.get(url) === current) {
        this.entries.delete(url)
        current.controller.abort()
      }
    }
    signal.addEventListener('abort', release, { once: true })
    try {
      const bytes = await current.bytes
      current.complete = true
      if (signal.aborted) throw aborted()
      // Workers take ownership of their input. Keep the native parent intact
      // for siblings and direction changes in this bounded LRU.
      return bytes.slice(0)
    } catch (error) {
      if (!signal.aborted && this.entries.get(url) === current) this.entries.delete(url)
      throw error
    } finally {
      signal.removeEventListener('abort', release)
      if (!signal.aborted) release()
      for (const [key, item] of this.entries) {
        if (this.entries.size <= 12) break
        if (item.complete && item.users === 0) this.entries.delete(key)
      }
    }
  }

  clear(): void {
    for (const entry of this.entries.values()) entry.controller.abort()
    this.entries.clear()
  }
}

interface Cell {
  id: TileId
  active: boolean
  data?: TileData
  root?: THREE.Group
  visibility?: TileVisibility
  archiveRevision?:number
  fronts?:Front[]
  mock?: AbortController
  live?: AbortController
  liveRevision?: number
  lastUse: number
  byteLength?: number
  retryAt: number
}

export type CenterlineEvent =
  | { type: 'load'; tile: TileId; lines: readonly RoadLine[]; source: Source }
  | { type: 'unload'; tile: TileId }

const tileKey = (tile: TileId) => `${tile.z}/${tile.x}/${tile.y}`
const wrap = (x: number) => ((x % GRID) + GRID) % GRID

function neighborhood(center: TileId): TileId[] {
  const cells: TileId[] = []
  // Shift the window inward at the Mercator cutoffs. The HUD still reports
  // the vehicle's actual tile even when it lies in the first or last row.
  const centerY = Math.max(1, Math.min(GRID - 2, center.y))
  for (let dy = -1; dy <= 1; dy++) {
    const y = centerY + dy
    for (let dx = -1; dx <= 1; dx++) cells.push({ z: ZOOM, x: wrap(center.x + dx), y })
  }
  return cells
}

function distance(a: TileId, b: TileId): number {
  const x = Math.abs(a.x - b.x)
  return Math.max(Math.min(x, GRID - x), Math.abs(a.y - b.y))
}

/** The 3×3 displayed window is the only owner of GPU geometry. Its one-cell
 * hysteresis rim holds CPU data, including the predicted forward window. */
export class TileStream {
  private pool = new WorkerPool()
  private readonly view = new StreetView()
  private readonly batches = new StreetBatches()
  // Own caster programs so a hot reload can release them without losing the
  // context. Three r180 keeps its default opaque depth material private.
  private readonly depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
  private district='custom'
  private event?:import('../core/cities').CircuitId
  get atlantic(){return this.mode!=='mock'&&this.district==='atlantic'}
  get circuit(){return this.mode==='mock'?undefined:this.event}
  readonly chart=new CoastalMap()
  private readonly archive=new DistrictArchive()
  readonly buildingAtlas=new BuildingAtlas()
  private readonly native = new NativeTiles()
  private readonly materials?: TileMaterials
  readonly crossings:Crossings
  readonly sightline = new Sightline()
  private readonly furniture?: StreetFurniture
  private readonly cells = new Map<string, Cell>()
  private readonly rimLimit = rimBudget()
  private readonly listeners = new Set<(event: CenterlineEvent) => void>()
  private current: TileId
  private windowKey = ''
  private mode: SourceMode = 'auto'
  private quality: Quality = 'high'
  private buildingsVisible = true
  private revision = 0
  private source?: TileSource
  private metadata?: AbortController
  private metadataRetryAt = 0
  private liveRetryAt = 0
  private checkAt = 0
  private disposed = false

  grade?:Grade
  private survey?:AbortController
  private preparing?:WildId|'gate'
  private setElevation() {
    const zone=reliefAt(this.frame)
    const grid=zone && this.mode==='mock'
    const marine=this.district==='gate' && this.mode!=='mock' && !this.planOnly
    const active=marine?{id:'gate' as const,loaded:marinSurvey()}:this.planOnly || grid?undefined:zone
    this.grade=this.atlantic?Grade.atlantic(this.frame):this.circuit==='monaco'?Grade.circuit(this.frame):grid?undefined:Grade.at(this.frame,this.district==='tokyo'&&this.mode!=='mock',marine)
    if(this.materials){
      this.materials.rural.value=!!this.grade?.relief||this.atlantic
      this.materials.valley.value=!!this.grade?.valley
    }
    if(active && this.preparing===active.id)return
    this.survey?.abort()
    this.survey=undefined
    this.preparing=active?.id
    if(!active)return
    if(active.loaded) {
      if(active.id==='gate')this.pool.marin(active.loaded)
      else this.pool.terrain(active.loaded)
      return
    }
    const ctrl=this.survey=new AbortController()
    void readPacked(surveys['../data/relief/'+active.id+'.bin'],ctrl.signal,active.id==='fuji'?9_800_000:active.id==='furka'?6_200_000:4_000_000).then(buffer=>{
      if(ctrl.signal.aborted || this.disposed || this.survey!==ctrl)return
      if(active.id==='gate'){
        const data=decodeMarin(buffer)
        this.pool.marin(data)
        installMarin(data)
        this.grade=Grade.at(this.frame,false,true)
        return
      }
      const data=decodeRelief(active.id,buffer)
      this.pool.terrain(data)
      installRelief(data)
      this.grade=Grade.at(this.frame)
      if(this.materials)this.materials.rural.value=true
    }).catch(()=>{/* Keep drivable flat roads if a terrain file is unavailable. */})
      .finally(()=>{
        if(this.survey===ctrl)this.survey=undefined
      })
  }
  constructor(private scene: THREE.Scene, private frame: LocalFrame, maxAnisotropy = 1,
    private light?: GroundLight, private readonly planOnly = false,
    launch?:{id:string;countryCode:string;mode:SourceMode;circuit?:import('../core/cities').CircuitId}) {
    this.crossings=new Crossings(frame)
    if(launch){this.mode=launch.mode;this.event=launch.circuit;this.district=launch.id}
    this.setElevation()
    if (!planOnly) {
      this.furniture = new StreetFurniture(this.sightline)
      this.materials = new TileMaterials(maxAnisotropy, light, this.sightline)
      this.materials.rural.value=!!this.grade?.relief||this.atlantic
      this.materials.valley.value=!!this.grade?.valley
      this.materials?.setRoadFrame(frame)
    }
    if(launch)this.setRegion(launch.countryCode,launch.id,launch.circuit)
    this.current = frame.tileAt(0, 0)
    this.update(0, 0, 0, 0)
  }

  update(x: number, z: number, heading: number, speed: number): void {
    if (this.disposed || this.survey) return
    this.current = this.frame.tileAt(x, z)
    const ahead = this.frame.tileAt(x + Math.sin(heading) * speed * 8, z - Math.cos(heading) * speed * 8)
    const key = `${tileKey(this.current)}:${tileKey(ahead)}`
    const now = performance.now()
    if (this.windowKey === key && now < this.checkAt) return
    this.windowKey = key
    this.checkAt = now + 500
    if (!this.circuit && !this.atlantic && this.mode === 'auto' && !this.source && !this.metadata && now >= this.metadataRetryAt) this.readMetadata()

    // Center first, then the surrounding cells, then the predicted frontier.
    const core = neighborhood(this.current).sort((a, b) => distance(a, this.current) - distance(b, this.current))
    const visible = new Set(core.map(tileKey))
    const predicted = neighborhood(ahead).filter(tile => !visible.has(tileKey(tile)) && distance(tile, this.current) <= 2)
    const wanted = new Set([...visible, ...predicted.map(tileKey)])
    for (const [id, cell] of this.cells) {
      cell.active = visible.has(id)
      if (!cell.active) this.detach(cell)
      if (!wanted.has(id)) {
        cell.mock?.abort()
        cell.live?.abort()
        cell.mock = undefined
        cell.live = undefined
        if (!cell.data || distance(cell.id, this.current) > 2) this.cells.delete(id)
      }
    }
    limitRim(this.cells, wanted, this.rimLimit)
    for (const tile of [...core, ...predicted]) {
      const id = tileKey(tile)
      let cell = this.cells.get(id)
      if (!cell) {
        cell = { id: tile, active: visible.has(id), retryAt: 0, lastUse: now }
        this.cells.set(id, cell)
      }
      cell.lastUse = now
      if (cell.active && cell.data && !cell.root) this.attach(cell, cell.data)
      const priority = cell.active ? distance(tile, this.current) : 8
      const archive=(!!this.circuit||preferArchive(this.district,this.mode)) && cell.archiveRevision!==this.revision
      if(!cell.mock){
        const stale=cell.data?.source==='mock'&&
          (this.mode==='mock'?!!cell.fronts:this.fronts(cell)!==cell.fronts)
        if(!cell.data||stale||(this.mode==='mock'&&cell.data.source!=='mock')||
          (archive&&(this.mode==='atlas'||cell.data.source==='mock')))this.requestMock(cell,priority,archive)
      }
      if (!this.circuit && !this.atlantic && this.mode === 'auto' && this.source && !cell.live && now >= Math.max(cell.retryAt, this.liveRetryAt) && cell.liveRevision !== this.revision) {
        this.requestLive(cell, this.source, priority)
      }
    }
  }

  private readMetadata(): void {
    const controller = new AbortController()
    this.metadata = controller
    void fetchSource(controller.signal).then(source => {
      if (controller.signal.aborted) return
      this.source = source
      this.checkAt = 0
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) this.metadataRetryAt = performance.now() + (error instanceof ServiceError ? error.retryDelay : RETRY_DELAY)
    }).finally(() => {
      if (this.metadata === controller) this.metadata = undefined
    })
  }

  private fronts(cell:Cell){
    const borders=boundaries(cell.id,id=>this.cells.get(tileKey(id))?.data,
      id=>this.frame.tileGroundSize(id),cell.fronts)
    return borders.length?borders:undefined
  }

  private requestMock(cell: Cell, priority: number, archive:boolean): void {
    const controller = new AbortController()
    cell.mock = controller
    const job = { id: cell.id, planOnly:this.planOnly, valley:this.grade?.valley, marine:!!this.grade?.marin, size: this.frame.tileGroundSize(cell.id),
      flatGrid:this.mode==='mock' && !!reliefAt(this.frame), source: 'mock' as const }
    let fronts:Front[]|undefined
    const fallback=()=>{
      fronts=this.mode==='mock'?undefined:this.fronts(cell)
      return this.pool.run({...job,fronts},controller.signal,priority)
    }
    const load=async()=>{
      cell.archiveRevision=this.revision
      if(this.atlantic){
        this.chart.prepare()
        try{
          return await this.pool.run({...job,atlantic:true,source:'archive'},controller.signal,priority)
        }catch{
          if(controller.signal.aborted)throw controller.signal.reason
          const {coastTile}=await import('../workers/coast')
          return coastTile({...job,requestId:0})
        }
      }
      if(this.circuit){
        try{
          return await this.pool.run({...job,circuit:this.circuit,source:'archive'},controller.signal,priority)
        }catch{
          if(controller.signal.aborted)throw controller.signal.reason
          // A browser can reject module workers. Keep the closed road
          // intact even if the main thread has to construct this one tile.
          const {circuitTile}=await import('../workers/circuit')
          return circuitTile({...job,requestId:0})
        }
      }
      const [data,buildings]=await Promise.all([
        this.archive.get(this.district,cell.id),this.planOnly?undefined:this.buildingAtlas.get(cell.id),
      ])
      if (data && !controller.signal.aborted) {
        try {
          return await this.pool.run({...job,...data,buildings,source:'archive'},controller.signal,priority)
        } catch { /* Unsupported or damaged snapshots still have a deterministic grid. */ }
      }
      return fallback()
    }
    void (archive?load():fallback()).then(data => {
      if (controller.signal.aborted) return
      // A faster live response takes precedence over the bootstrap placeholder.
      if (this.mode === 'auto' && cell.data?.source === 'live') return
      cell.fronts=fronts
      this.install(cell, data)
    }).catch(() => { /* Aborted placeholders never replace a visible cell. */ }).finally(() => {
      if (cell.mock === controller) cell.mock = undefined
    })
  }

  private requestLive(cell: Cell, source: TileSource, priority: number): void {
    const controller = new AbortController()
    cell.live = controller
    const sourceId = parentTile(cell.id, source.nativeZoom)
    void Promise.all([
      this.native.read(tileUrl(source, sourceId),controller.signal),
      this.planOnly?undefined:this.buildingAtlas.get(cell.id),
    ]).then(([bytes,buildings]) => {
      if(controller.signal.aborted)throw controller.signal.reason
      const job = { id: cell.id, planOnly:this.planOnly, valley:this.grade?.valley, marine:!!this.grade?.marin, size: this.frame.tileGroundSize(cell.id), source: 'live' as const, sourceId, bytes, buildings }
      // Once bytes are available, decode the actual home square before
      // building additional placeholder blocks. Keep speculative work last.
      return this.pool.run(job, controller.signal, priority - .25)
    }).then(data => {
      if (controller.signal.aborted) return
      this.install(cell, data)
      cell.liveRevision = this.revision
      cell.mock?.abort()
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return
      cell.retryAt = performance.now() + (error instanceof ServiceError ? error.retryDelay : RETRY_DELAY)
      if (error instanceof ServiceError && error.status === 429) this.liveRetryAt = Math.max(this.liveRetryAt, cell.retryAt)
    }).finally(() => {
      if (cell.live === controller) cell.live = undefined
    })
  }

  setMode(mode: SourceMode): void {
    if (this.disposed) return
    // Replacing an entire mountain chart by a demo city also changes the
    // vertical reference. Never mix the old hills and flat demo geometry.
    const swap=(mode==='mock')!==(this.mode==='mock') && (this.event||this.district==='atlantic'||this.district==='tokyo'||this.district==='gate'||reliefAt(this.frame))
    this.mode = mode
    if(swap)this.reset()
    else this.cancelRequests()
  }

  private cancelRequests(): void {
    this.revision++
    this.metadata?.abort()
    this.metadata = undefined
    this.source = undefined
    this.native.clear()
    this.archive.clear()
    this.chart.clear()
    this.buildingAtlas.clear()
    this.metadataRetryAt = this.checkAt = 0
    this.liveRetryAt = 0
    for (const cell of this.cells.values()) {
      cell.mock?.abort()
      cell.live?.abort()
      cell.mock = undefined
      cell.live = undefined
      cell.retryAt = 0
    }
  }

  /** Called after the frame has moved to another destination. Keep shared GPU
   * resources and subscriptions, release the old city's geometry and queues.
   * The next update schedules the new window after the vehicle is reset. */
  reset(): void {
    if (this.disposed) return
    this.cancelRequests()
    this.preparing=undefined
    this.pool.dispose()
    for (const cell of this.cells.values()) this.detach(cell)
    this.batches.dispose()
    this.cells.clear()
    this.pool = new WorkerPool()
    this.current = this.frame.tileAt(0, 0)
    this.windowKey = ''
    this.setElevation()
    this.materials?.setRoadFrame(this.frame)
  }

  private install(cell: Cell, data: TileData): void {
    this.detach(cell)
    cell.data = data
    if(data.source!=='mock')cell.fronts=undefined
    this.checkAt=0
    cell.byteLength = undefined
    if (cell.active) this.attach(cell, data)
  }

  private attach(cell: Cell, data: TileData): void {
    const root = new THREE.Group()
    root.name = `tile-${tileKey(cell.id)}`
    if (this.materials && this.furniture) this.attachScenery(cell, data, root, this.materials, this.furniture)
    cell.root = root
    if(data.envelopes)this.materials?.envelope(true)
    this.position(cell)
    this.scene.add(root)
    for (const notify of this.listeners) notify({ type: 'load', tile: cell.id, source: data.source, lines: data.centerlines })
  }

  private attachScenery(cell: Cell, data: TileData, root: THREE.Group, materials: TileMaterials, furniture: StreetFurniture) {
    const visibility = new TileVisibility(this.frame.tileGroundSize(cell.id))
    for (const name of groups) {
      const batch = data.meshes[name]
      if (!batch?.indices.length) continue
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(batch.positions, 3))
      geometry.setAttribute('normal', new THREE.BufferAttribute(batch.normals, 3, batch.normals instanceof Int8Array))
      geometry.setAttribute('color', new THREE.BufferAttribute(batch.colors, 3, batch.colors instanceof Uint8Array))
      if (batch.facade) geometry.setAttribute('wallProfile', new THREE.BufferAttribute(batch.facade, 4))
      if (batch.uvs) geometry.setAttribute('uv', new THREE.BufferAttribute(batch.uvs, 2))
      if (batch.roadInfo) geometry.setAttribute('roadInfo', new THREE.BufferAttribute(batch.roadInfo,batch.roadInfo instanceof Uint16Array?2:3))
      visibility.index(geometry, batch, name === 'buildings')
      const mesh = new THREE.Mesh(geometry, materials.forGroup(name))
      mesh.name = name
      mesh.receiveShadow = true
      if (name === 'buildings') mesh.layers.enable(1)
      else mesh.layers.enable(2)
      root.add(mesh)
    }
    if (data.furniture) {
      const trees=data.source==='mock' ? data.furniture.trees : offChart(data.furniture.trees,this.frame,cell.id)
      const lamps=data.source==='mock' ? data.furniture.lamps : offChart(data.furniture.lamps,this.frame,cell.id,true)
      if(trees!==data.furniture.trees || lamps!==data.furniture.lamps)data.furniture={...data.furniture,trees,lamps}
      furniture.attach(root,data.furniture,this.quality,this.grade && Grade.tile(cell.id,this.frame.tileGroundSize(cell.id),this.grade.valley,!!this.grade.marin))
    }
    if (!this.buildingsVisible) this.showBuildingObjects(root, false)
    for (const object of root.children) {
      if (object instanceof THREE.InstancedMesh) object.layers.enable(1)
      // Keep Three's per-material cutout variant for the tree canopy. It is
      // disposed with its alpha-tested source material in StreetFurniture.
      if (object instanceof THREE.Mesh && object.name !== 'Street trees') object.customDepthMaterial = this.depth
    }
    visibility.furniture(root)
    cell.visibility = visibility
    this.view.invalidate()
    this.crossings.invalidate()
    this.light?.invalidate()
  }

  /** Yield just the active window. The map caches paths by tile payload,
   * so a live replacement cannot retain stale geometry under the same key. */
  *activeTiles(): IterableIterator<Readonly<TileData>> {
    for (const cell of this.cells.values()) if (cell.root && cell.data) yield cell.data
  }

  private detach(cell: Cell): void {
    if (!cell.root) return
    this.view.invalidate()
    this.light?.invalidate()
    this.crossings.invalidate()
    if(cell.data?.envelopes)this.materials?.envelope(false)
    cell.root.removeFromParent()
    for (const child of cell.root.children) {
      if (child instanceof THREE.InstancedMesh) child.dispose()
      else if (child instanceof THREE.Mesh) child.geometry.dispose()
    }
    cell.root.clear()
    cell.root = undefined
    cell.visibility = undefined
    for (const notify of this.listeners) notify({ type: 'unload', tile: cell.id })
  }

  private position(cell: Cell): void {
    if (!cell.root) return
    const { x, z, scale } = this.frame.tileTransform(cell.id)
    cell.root.position.set(x, 0, z)
    cell.root.scale.set(scale, 1, scale)
  }

  advanceStreetLife(dt: number, raining = false, closed=false) {
    this.crossings.advance(dt,this.cells.values(),closed)
    const clock=this.crossings.seconds
    this.furniture?.advance(dt,raining,closed?-1-clock:clock,this.crossings.square)
    this.materials?.advanceRain(dt,raining)
  }

  setNightFactor(value: number, ground?: THREE.ColorRepresentation): void {
    this.materials?.setNightFactor(value, ground)
    this.furniture?.setNightFactor(value)
  }

  /** Signs and obstruction lights belong to the procedural facades and rooftops. */
  private showBuildingObjects(root: THREE.Group, visible: boolean) {
    for (const child of root.children) {
      if (child.name === 'buildings' || child.name === 'Storefront signs' || child.name === 'Rooftop beacons') {
        child.visible = visible
      }
    }
  }

  setBuildingsVisible(visible: boolean): void {
    if (this.disposed || visible === this.buildingsVisible) return
    this.light?.invalidate()
    this.view.invalidate()
    this.buildingsVisible = visible
    for (const cell of this.cells.values()) {
      if (cell.root) this.showBuildingObjects(cell.root, visible)
    }
  }

  setRegion(country:string,city?:string,circuit?:import('../core/cities').CircuitId) {
    this.event=circuit
    this.district=city??'custom'
    if (this.district==='custom' && this.mode==='atlas') this.mode='auto'
    this.furniture?.setRegion(country)
    this.materials?.setRegion(country,city,!!circuit&&circuit!=='monaco')
  }

  setWaterReflection(map: THREE.Texture | null, projection?: THREE.Matrix4, strength=1) {
    this.materials?.water.reflect(map,projection,strength)
  }

  setStreetReflection(map: THREE.Texture | null, projection?: THREE.Matrix4) {
    this.materials?.setStreetReflection(map, projection)
  }

  setWetness(value: number): void { this.materials?.setWetness(value) }

  reflectStreet(strip: CityStrip, position: THREE.Vector3, revision: number, speed=0, dt=1/60) {
    strip.update(this.quality === 'high' && this.buildingsVisible, position, revision, this.cells.values(),
      speed, dt, this.grade?.elevation(position.x,position.z)??0)
  }

  setCarReflection(left: THREE.Vector3, right: THREE.Vector3, strength: number,quad=false) {
    this.materials?.setCarReflection(left, right, strength,quad)
  }

  setQuality(quality: Quality): void {
    if (this.disposed || this.quality === quality) return
    this.quality = quality
    this.view.invalidate()
    this.materials?.setQuality(quality)
    for (const cell of this.cells.values()) {
      if (cell.root) this.furniture?.setQuality(cell.root, quality)
    }
  }

  prepareView(camera: THREE.PerspectiveCamera, density: number) {
    const height=camera.position.y-(this.grade?.elevation(camera.position.x,camera.position.z)??0)
    this.light?.update(camera.position.x,camera.position.z,this.cells.values(),this.buildingsVisible,
      this.quality==='high' && height<36)
    // Low gables remain visible across the lake. Denser city centres
    // use the shorter detailed band and their skyline silhouettes.
    this.view.buildingRange=this.grade?.relief?.volcano?1010:470
    if (!this.view.update(camera, density,height)) return
    for (const cell of this.cells.values()) {
      if (!cell.root) continue
      cell.visibility?.update(this.view,cell.root)
      this.batches.collect(cell.root)
    }
    this.batches.flush(this.scene)
  }

  rebase(): void {
    this.crossings.invalidate()
    this.view.invalidate()
    this.setElevation()
    this.materials?.setRoadFrame(this.frame)
    for (const cell of this.cells.values()) this.position(cell)
  }

  /** Replays resident tiles to new subscribers. Coordinates stay tile-local
   * across rebases; LocalFrame.tileTransform maps them to the current world. */
  onCenterlines(listener: (event: CenterlineEvent) => void): () => void {
    this.listeners.add(listener)
    for (const cell of this.cells.values()) {
      if (cell.root && cell.data) listener({ type: 'load', tile: cell.id, source: cell.data.source, lines: cell.data.centerlines })
    }
    return () => { this.listeners.delete(listener) }
  }

  /** Borrowed by the continuous lake sheet. The stream owns the material. */
  get water(){return this.materials?.water}
  get lakeMaterial(){return this.materials?.surfaces}

  /** A nine-bit mask limits cutouts to resident tiles which supply their own
   * shoreline and land. Placeholders never expose holes in the scene. */
  basinFrame(out:THREE.Vector4) {
    if(this.grade?.marin){out.w=0;return 60}
    if(this.grade?.relief?.id==='fuji'){
      out.w=0
      return 9
    }
    const c=this.current
    let mask=0,drop=0
    for (const cell of this.cells.values()) {
      if (!cell.root || !cell.data?.basin) continue
      const x=cell.id.x-c.x+1,z=cell.id.y-c.y+1
      if (x===1 && z===1) drop=cell.data.basin
      if (x>=0&&x<=2&&z>=0&&z<=2) mask|=1<<(x+3*z)
    }
    if (mask) {
      const p=this.frame.tilePosition(c), span=this.frame.tileSize(c.z)
      out.set(p.x-span,p.z-span,1/span,mask)
    } else out.w=0
    return drop
  }

  stats() {
    const cells = neighborhood(this.current).map(id => !!this.cells.get(tileKey(id))?.root)
    const source: Source = this.cells.get(tileKey(this.current))?.data?.source ?? 'mock'
    return { loadedTiles: cells.filter(Boolean).length, tile: this.current, source, mode: this.mode, cells }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.survey?.abort()
    this.cancelRequests()
    for (const cell of this.cells.values()) this.detach(cell)
    this.batches.dispose()
    this.listeners.clear()
    this.cells.clear()
    this.pool.dispose()
    this.depth.dispose()
    this.furniture?.dispose()
    this.materials?.dispose()
  }
}
