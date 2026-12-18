import type { Point } from './clipping'

/** Section stream common to both PLATEAU sources. Rings are signed so
 * a footprint crossing the boundary of a courtyard retains the opening. */
export class Sections {
  private data: DataView
  private cursor = 0

  constructor(url: string) {
    const bytes = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0))
    this.data = new DataView(bytes.buffer)
  }
  get done() { return this.cursor >= this.data.byteLength }

  read() {
    const value = this.data.getInt16(this.cursor, true)
    this.cursor += 2
    return value
  }

  polygons(unit=.1) {
    const polygons: Point[][][] = []
    for (let n = this.read(); n; n = this.read()) {
      const ring: Point[] = []
      for (let i = 0; i < Math.abs(n); i++) ring.push({ x: this.read() * unit, z: this.read() * unit })
      if (n > 0) polygons.push([ring])
      else polygons[polygons.length - 1].push(ring)
    }
    return polygons
  }
}
