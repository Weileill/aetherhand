import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  Uint16BufferAttribute,
} from 'three'
import type { DepthMap } from '../tracking/depth'
import { atDepth, toScreen, type View } from '../game/flight'
import type { Rect } from './layout'

// Depth-only surface. A small setback tolerates uncertainty in scale and
// keeps the impact on its support visible. Never bridge a depth jump.
export class DepthMask {
  private geometry = new BufferGeometry()
  private positions = new Float32BufferAttribute(new Float32Array(80 * 80 * 3), 3)
  private faces = new Uint16BufferAttribute(new Uint16Array(80 * 80 * 6), 1)
  private last?: DepthMap
  private crop?: Rect
  readonly mesh = new Mesh(this.geometry, new MeshBasicMaterial({ colorWrite: false, side: DoubleSide }))
  constructor() {
    this.geometry.setAttribute('position', this.positions)
    this.geometry.setIndex(this.faces)
    this.mesh.visible = false
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -101
  }
  set(map: DepthMap | undefined, crop: Rect, mirror: boolean, view: View) {
    this.mesh.visible = !!map
    if (!map) {
      this.last = undefined
      return
    }
    if (map === this.last && crop === this.crop) return
    this.crop = crop
    this.last = map
    const { width: w, height: h, distance } = map
    const step = Math.ceil(Math.max(w, h) / 80)
    const stride = Math.ceil(w / step)
    let index = 0,
      triangles = 0
    const triangle = (a: number, b: number, c: number) => {
      const z1 = -this.positions.getZ(a),
        z2 = -this.positions.getZ(b),
        z3 = -this.positions.getZ(c)
      if (Math.min(z1, z2, z3) * 1.21 < Math.max(z1, z2, z3) || !z1) return
      this.faces.setXYZ(3 * triangles++, a, b, c)
    }
    for (let y = 0; y < h; y += step)
      for (let x = 0; x < w; x += step) {
        const d = distance[y * w + x]
        const point = toScreen({ x: (x + 0.5) / w, y: (y + 0.5) / h }, crop, mirror)
        const vertex = atDepth(point, d * 1.22, view)
        this.positions.setXYZ(index, vertex.x, vertex.y, vertex.z)
        if (x && y) {
          triangle(index - stride - 1, index - stride, index)
          triangle(index - stride - 1, index, index - 1)
        }
        index++
      }
    this.positions.needsUpdate = this.faces.needsUpdate = true
    this.geometry.setDrawRange(0, triangles * 3)
  }
}
