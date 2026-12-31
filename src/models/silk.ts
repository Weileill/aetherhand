import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
} from 'three'
import { clamp } from '../game/flight'

const steps = 48,
  strands = 4
const ease = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 3

// The little patch at the impact sits in the tangent plane. Radials fork
// and adjacent threads sag inwards, leaving the underlying surface visible.
function patch() {
  const lines: number[] = []
  const ray = (i: number, r: number) => {
    const a = (i * Math.PI) / 5 + 0.09 * Math.sin(i * 17.2),
      s = r * (0.86 + 0.13 * Math.cos(i * 5.7))
    return new Vector3(s * Math.cos(a), s * Math.sin(a), 0.025)
  }
  for (let i = 0; i < 10; i++) {
    const edge = ray(i, 1)
    lines.push(0, 0, 0.055, ...edge.toArray(), ...ray(i, 0.52).toArray(), ...ray(i + 0.34, 0.82).toArray())
    for (const r of [0.22, 0.39, 0.68]) {
      if (r > 0.6 && i % 3 === 0) continue
      const a = ray(i, r),
        b = ray((i + 1) % 10, r)
      const c = a.clone().lerp(b, 0.5).multiplyScalar(0.84)
      lines.push(...a.toArray(), ...c.toArray(), ...c.toArray(), ...b.toArray())
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(lines, 3))
  return new LineSegments(
    geometry,
    new LineBasicMaterial({ color: 0xe7f8ff, transparent: true, depthWrite: false }),
  )
}

export class Silk {
  readonly root = new Group()
  private vertices = new BufferAttribute(new Float32Array((steps + 1) * 2 * strands * 3), 3).setUsage(
    DynamicDrawUsage,
  )
  private film = new MeshBasicMaterial({
    vertexColors: true,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
  })
  private patch = patch()
  private axis = new Vector3()
  private side = new Vector3()
  private across = new Vector3()
  private temp = new Vector3()

  constructor() {
    const geometry = new BufferGeometry(),
      indices: number[] = [],
      colors: number[] = []
    for (let j = 0; j < strands; j++)
      for (let i = 0; i <= steps; i++) {
        const k = (j * (steps + 1) + i) * 2
        if (i) indices.push(k - 2, k - 1, k, k - 1, k + 1, k)
        const core = j === 0
        colors.push(...(core ? [0.18, 0.31, 0.43, 1, 1, 1] : [0.23, 0.38, 0.53, 0.77, 0.94, 1]))
      }
    geometry.setAttribute('position', this.vertices)
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
    geometry.setIndex(indices)
    const cable = new Mesh(geometry, this.film)
    cable.frustumCulled = false
    cable.renderOrder = 5
    this.root.add(cable, this.patch)
  }
  update(
    from: Vector3,
    to: Vector3,
    surface: Quaternion,
    age: number,
    focal: number,
    opacity: number,
    attached: boolean,
  ) {
    const lead = ease(age / 0.165)
    const hit = Math.max(0, age - 0.135)
    const length = this.axis.subVectors(to, from).length()
    this.axis.normalize()
    this.side.crossVectors(this.axis, from)
    if (this.side.lengthSq() < 1e-8) this.side.set(1, 0, 0)
    this.side.normalize()
    this.across.crossVectors(this.axis, this.side).normalize()
    const kick = Math.exp(-hit * 8)
    let k = 0
    for (let j = 0; j < strands; j++) {
      for (let i = 0; i <= steps; i++) {
        const u = i / steps,
          t = u * lead,
          edge = Math.sin(Math.PI * u)
        const p = this.temp.lerpVectors(from, to, t)
        const pixels = Math.max(0.0001, -p.z / focal)
        const theta = 42 * t - age * 32 + j * 2.09
        const spread = (j === 0 ? 0 : 1) * pixels * (1.4 + 11 * kick) * edge
        const tension = Math.sin(12 * u - age * 24) * kick * edge
        p.addScaledVector(this.side, Math.cos(theta) * spread + pixels * 7 * tension)
        p.addScaledVector(this.across, Math.sin(theta) * spread)
        p.y -= Math.min(length, 0.95) * edge * (0.018 + 0.055 * kick) * lead
        const width = pixels * (j === 0 ? 1.95 : 0.61) * (1 - 0.52 * u)
        p.addScaledVector(this.side, -width)
        this.vertices.setXYZ(k++, p.x, p.y, p.z)
        p.addScaledVector(this.side, 2 * width)
        this.vertices.setXYZ(k++, p.x, p.y, p.z)
      }
    }
    this.vertices.needsUpdate = true
    this.film.opacity = opacity * 0.98
    this.patch.visible = attached && hit > 0
    if (this.patch.visible) {
      this.patch.material.opacity = 0.92 * opacity
      this.patch.quaternion.copy(surface)
      this.patch.position.copy(to)
      this.patch.scale.setScalar(clamp((-to.z * 39) / focal, 0.025, 0.17) * ease(hit / 0.11))
    }
  }
  dispose() {
    this.root.removeFromParent()
    for (const item of this.root.children as (Mesh | LineSegments)[]) item.geometry.dispose()
    this.film.dispose()
    this.patch.material.dispose()
  }
}
