import { Vector3, Vector4 } from 'three'
import type { Point } from '../../src/types'

// Three simultaneous cuts, each defined in screen space at the instant of impact.
export class Rifts {
  lines = [new Vector4(), new Vector4(), new Vector4()]
  ages = new Vector3(2, 2, 2)
  forces = new Vector3()
  push(a: Point, b: Point, power: number) {
    const dx = b.x - a.x,
      dy = b.y - a.y
    const length = Math.hypot(dx, dy)
    if (length < 2) return
    this.lines[2].copy(this.lines[1])
    this.lines[1].copy(this.lines[0])
    this.lines[0].set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, -dy / length, dx / length)
    this.ages.set(0, this.ages.x, this.ages.y)
    this.forces.set(power, this.forces.x, this.forces.y)
  }
  clear() {
    this.ages.setScalar(2)
  }
}
